import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const namespace = 'urn:workbench:simulate-active-process';

function process(name, { unsupportedAlpha, alternateBeta }) {
  const alternate = name === 'Beta' && alternateBeta
    ? `<bpmn:startEvent id="StartBetaAlternate" name="Alternate Beta"/>
    <bpmn:sequenceFlow id="AlternateEntry" sourceRef="StartBetaAlternate" targetRef="ReviewBeta"/>`
    : '';
  const review = name === 'Alpha' && unsupportedAlpha
    ? '<bpmn:callActivity id="ReviewAlpha" name="Call Beta" calledElement="Beta"/>'
    : `<bpmn:userTask id="Review${name}" name="Review ${name}"/>`;
  return `<bpmn:process id="${name}" name="${name}" isExecutable="true">
    <bpmn:startEvent id="Start${name}" name="Start ${name}"/>
    ${review}
    <bpmn:endEvent id="End${name}" name="End ${name}"/>
    <bpmn:sequenceFlow id="Entry${name}" sourceRef="Start${name}" targetRef="Review${name}"/>
    <bpmn:sequenceFlow id="Exit${name}" sourceRef="Review${name}" targetRef="End${name}"/>
    ${alternate}
  </bpmn:process>`;
}

function shape(id, x, y, width, height) {
  return `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}">
    <dc:Bounds x="${x}" y="${y}" width="${width}" height="${height}"/>
  </bpmndi:BPMNShape>`;
}

function edge(id, fromX, toX) {
  return `<bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">
    <di:waypoint x="${fromX}" y="110"/><di:waypoint x="${toX}" y="110"/>
  </bpmndi:BPMNEdge>`;
}

function diagram(name, reference, extraPlane = '') {
  return `<bpmndi:BPMNDiagram id="${name}View">
    <bpmndi:BPMNPlane id="${name}Plane" ${reference}>
      ${shape('Start' + name, 60, 92, 36, 36)}
      ${shape('Review' + name, 130, 80, 120, 60)}
      ${shape('End' + name, 300, 92, 36, 36)}
      ${edge('Entry' + name, 96, 130)}
      ${edge('Exit' + name, 250, 300)}
    </bpmndi:BPMNPlane>
    ${extraPlane}
  </bpmndi:BPMNDiagram>`;
}

function twoProcesses(options = {}) {
  const {
    betaReference = 'bpmnElement="Beta"', extraDiagram = '', extraPlane = '', extraRoot = '', noDi = false,
  } = options;
  const definitionsAttributes = [
    'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"',
    'xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"',
    'xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"',
    'xmlns:di="http://www.omg.org/spec/DD/20100524/DI"',
    `xmlns:scope="${namespace}"`,
    `targetNamespace="${namespace}"`,
  ].join(' ');
  // Match the normal download's XML declaration and attribute spacing.
  return `<?xml version="1.0" encoding="UTF-8"?><bpmn:definitions ${definitionsAttributes}>
  ${process('Alpha', options)}
  ${process('Beta', options)}
  ${extraRoot}
  ${noDi ? '' : diagram('Alpha', 'bpmnElement="Alpha"') + diagram('Beta', betaReference, extraPlane) + extraDiagram}
</bpmn:definitions>`;
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const select = (page, name) => page.getByRole('combobox', { name, exact: true });
const stage = page => page.getByTestId('diagram');
const token = page => select(page, 'Token').locator('option:checked');

async function open(page, name, xml) {
  await page.getByLabel('Open BPMN', { exact: true })
    .setInputFiles({ name: name + '.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await expect(page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible();
}

async function highlighted(page, id) {
  await expect(stage(page).locator('.has-token')).toHaveCount(1);
  await expect(stage(page).locator(`[data-element="${id}"].has-token`)).toHaveCount(1);
}

async function renameBetaTask(page, name) {
  await button(page, 'Properties').click();
  await stage(page).locator('[data-element="ReviewBeta"]').click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
  await button(page, 'Save name').click();
}

for (const [mode, unsupportedAlpha] of [['Modeler', false], ['Viewer', true]]) {
  test(`${mode} starts and steps Beta with its diagram open`, async ({ page }) => {
    await page.goto('/');
    await button(page, mode).click();
    const xml = twoProcesses({ unsupportedAlpha });
    await open(page, 'two-processes', xml);
    await select(page, 'Diagram').selectOption('BetaView');
    await expect(stage(page).locator('[data-element="StartBeta"]')).toBeVisible();
    await expect(stage(page).locator('[data-element="StartAlpha"]')).toHaveCount(0);

    await button(page, 'Simulate').click();
    await expect(select(page, 'Process')).toHaveValue('Beta');
    await expect(page.getByText(/Unsupported execution semantics for bpmn:CallActivity/)).toHaveCount(0);
    await expect(button(page, 'Start simulation')).toBeEnabled();
    await button(page, 'Start simulation').click();
    await expect(token(page)).toHaveText('1 · Start Beta');
    await highlighted(page, 'StartBeta');
    await button(page, 'Step').click();
    await expect(token(page)).toHaveText('2 · Review Beta');
    await highlighted(page, 'ReviewBeta');

    const download = page.waitForEvent('download');
    await button(page, 'BPMN ↓').click();
    expect(await readFile(await (await download).path())).toEqual(Buffer.from(xml));

    if (unsupportedAlpha) {
      await select(page, 'Process').selectOption('Alpha');
      await expect(page.getByText(/Unsupported execution semantics for bpmn:CallActivity/)).toBeVisible();
      await expect(button(page, 'Start simulation')).toBeDisabled();
      await select(page, 'Process').selectOption('Beta');
      await expect(button(page, 'Start simulation')).toBeEnabled();
      await button(page, 'Start simulation').click();
      await highlighted(page, 'StartBeta');
    }
  });
}

test('an implicit running Alpha stays active on Beta and Reset keeps the original start', async ({ page }) => {
  await page.goto('/');
  await open(page, 'running-alpha', twoProcesses());
  await button(page, 'Simulate').click();
  await expect(select(page, 'Process')).toHaveValue('Alpha');
  await button(page, 'Start simulation').click();
  await highlighted(page, 'StartAlpha');

  await select(page, 'Diagram').selectOption('BetaView');
  await expect(select(page, 'Process')).toHaveValue('Alpha');
  await expect(token(page)).toHaveText('1 · Start Alpha');
  await button(page, 'Step').click();
  await expect(token(page)).toHaveText('2 · Review Alpha');
  await expect(stage(page).locator('.has-token')).toHaveCount(0);
  await button(page, 'Viewer').click();
  await expect(select(page, 'Process')).toHaveValue('Alpha');
  await button(page, 'Reset').click();
  await expect(token(page)).toHaveText('1 · Start Alpha');
  await select(page, 'Diagram').selectOption('AlphaView');
  await highlighted(page, 'StartAlpha');
});

test('an explicit Process survives diagram and mode switches and an edit that ends the run', async ({ page }) => {
  await page.goto('/');
  await open(page, 'choose-alpha', twoProcesses());
  await select(page, 'Diagram').selectOption('BetaView');
  await button(page, 'Simulate').click();
  await select(page, 'Process').selectOption('Alpha');
  await select(page, 'Diagram').selectOption('AlphaView');
  await select(page, 'Diagram').selectOption('BetaView');
  await expect(select(page, 'Process')).toHaveValue('Alpha');
  await button(page, 'Start simulation').click();
  await expect(token(page)).toHaveText('1 · Start Alpha');

  await renameBetaTask(page, 'Renamed Beta review');
  await button(page, 'Viewer').click();
  await button(page, 'Simulate').click();
  await expect(select(page, 'Diagram')).toHaveValue('BetaView');
  await expect(select(page, 'Token')).toHaveCount(0);
  await expect(select(page, 'Process')).toHaveValue('Alpha');
  await button(page, 'Start simulation').click();
  await expect(token(page)).toHaveText('1 · Start Alpha');
});

test('a Modeler edit ends the Beta run and the next implicit start uses visible Beta', async ({ page }) => {
  await page.goto('/');
  const xml = twoProcesses({ unsupportedAlpha: true });
  await open(page, 'edit-after-start', xml);
  await select(page, 'Diagram').selectOption('BetaView');
  await button(page, 'Simulate').click();
  await expect(select(page, 'Process')).toHaveValue('Beta');
  await button(page, 'Start simulation').click();
  await highlighted(page, 'StartBeta');
  await button(page, 'Step').click();
  await expect(token(page)).toHaveText('2 · Review Beta');
  await highlighted(page, 'ReviewBeta');

  await renameBetaTask(page, 'Renamed Beta review');
  await expect(button(page, 'Undo')).toBeEnabled();
  await button(page, 'Simulate').click();
  await expect(select(page, 'Diagram')).toHaveValue('BetaView');
  await expect(stage(page).locator('[data-element="StartBeta"]')).toBeVisible();
  await expect(stage(page).locator('[data-element="StartAlpha"]')).toHaveCount(0);
  await expect(select(page, 'Token')).toHaveCount(0);
  await expect(stage(page).locator('.has-token')).toHaveCount(0);
  await expect(select(page, 'Process')).toHaveValue('Beta');
  await expect(button(page, 'Start simulation')).toBeEnabled();
  await button(page, 'Start simulation').click();
  await expect(token(page)).toHaveText('1 · Start Beta');
  await highlighted(page, 'StartBeta');
  await button(page, 'Step').click();
  await expect(token(page)).toHaveText('2 · Renamed Beta review');

  const download = page.waitForEvent('download');
  await button(page, 'BPMN ↓').click();
  expect(await readFile(await (await download).path(), 'utf8')).toContain('name="Renamed Beta review"');
  await button(page, 'Undo').click();
  await expect(button(page, 'Redo')).toBeEnabled();
  await expect(select(page, 'Token')).toHaveCount(0);
  await expect(select(page, 'Process')).toHaveValue('Beta');
  await button(page, 'Start simulation').click();
  await button(page, 'Step').click();
  await expect(token(page)).toHaveText('2 · Review Beta');

  await select(page, 'Process').selectOption('Alpha');
  await expect(select(page, 'Process')).toHaveValue('Alpha');
  await expect(page.getByText(/Unsupported execution semantics for bpmn:CallActivity/)).toBeVisible();
  await expect(button(page, 'Start simulation')).toBeDisabled();
});

test('choosing only a Start event keeps its process through diagram switches and Reset', async ({ page }) => {
  await page.goto('/');
  await open(page, 'choose-beta-start', twoProcesses({ alternateBeta: true }));
  await select(page, 'Diagram').selectOption('BetaView');
  await button(page, 'Simulate').click();
  await select(page, 'Start event').selectOption('StartBetaAlternate');

  await select(page, 'Diagram').selectOption('AlphaView');
  await button(page, 'Viewer').click();
  await expect(select(page, 'Process')).toHaveValue('Beta');
  await expect(select(page, 'Start event')).toHaveValue('StartBetaAlternate');
  await button(page, 'Start simulation').click();
  await expect(token(page)).toHaveText('1 · Alternate Beta');
  await button(page, 'Step').click();
  await expect(token(page)).toHaveText('2 · Review Beta');
  await button(page, 'Reset').click();
  await expect(token(page)).toHaveText('1 · Alternate Beta');

  await select(page, 'Process').selectOption('Alpha');
  await expect(select(page, 'Start event')).toHaveCount(0);
  await button(page, 'Start simulation').click();
  await expect(token(page)).toHaveText('1 · Start Alpha');
  await open(page, 'fresh-document', twoProcesses());
  await select(page, 'Diagram').selectOption('BetaView');
  await expect(select(page, 'Process')).toHaveValue('Beta');
});

test('a multi-pool Collaboration keeps the first process', async ({ page }) => {
  const xml = twoProcesses({
    extraRoot: `<bpmn:collaboration id="Pools">
      <bpmn:participant id="BetaPool" processRef="Beta"/>
      <bpmn:participant id="AlphaPool" processRef="Alpha"/>
    </bpmn:collaboration>`,
    extraDiagram: `<bpmndi:BPMNDiagram id="PoolsView">
      <bpmndi:BPMNPlane bpmnElement="Pools">
        ${shape('BetaPool', 30, 40, 360, 110)}
        ${shape('AlphaPool', 30, 160, 360, 110)}
      </bpmndi:BPMNPlane>
    </bpmndi:BPMNDiagram>`,
  });
  await page.goto('/');
  await open(page, 'pools', xml);
  await select(page, 'Diagram').selectOption('PoolsView');
  await expect(stage(page).locator('[data-element="BetaPool"]')).toBeVisible();
  await expect(stage(page).locator('[data-element="AlphaPool"]')).toBeVisible();
  await button(page, 'Simulate').click();
  await expect(select(page, 'Process')).toHaveValue('Alpha');
});

test('an implicit preview among several generated diagrams keeps the first process', async ({ page }) => {
  const xml = twoProcesses({
    noDi: true,
    extraRoot: '<bpmn:collaboration id="Pools"><bpmn:participant id="AlphaPool" processRef="Alpha"/></bpmn:collaboration>',
  });
  await page.goto('/');
  await open(page, 'generated-views', xml);
  const diagrams = select(page, 'Diagram');
  await expect(diagrams).toHaveValue('Beta_diagram');
  await expect(stage(page).locator('[data-element="StartBeta"]')).toBeVisible();
  await button(page, 'Simulate').click();
  await expect(select(page, 'Process')).toHaveValue('Alpha');
  await diagrams.selectOption('Pools_diagram');
  await diagrams.selectOption('Beta_diagram');
  await expect(select(page, 'Process')).toHaveValue('Beta');
});

const planeCases = [
  ['local QName', { betaReference: 'bpmnElement="scope:Beta"' }, 'Beta'],
  ['shadowed foreign QName', { betaReference: 'xmlns:scope="urn:foreign" bpmnElement="scope:Beta"' }, 'Alpha'],
  ['unresolved reference', { betaReference: 'bpmnElement="Missing"' }, 'Alpha'],
  ['duplicate Process ID', { extraRoot: '<bpmn:process id="Beta"/>' }, 'Alpha'],
  ['multiple planes', { extraPlane: '<bpmndi:BPMNPlane bpmnElement="Alpha"/>' }, 'Alpha'],
];
for (const [name, variant, expected] of planeCases) {
  test(`Simulate uses the scoped plane resolver for a ${name}`, async ({ page }) => {
    await page.goto('/');
    await open(page, 'plane-ownership', twoProcesses(variant));
    await select(page, 'Diagram').selectOption('BetaView');
    await button(page, 'Simulate').click();
    await expect(select(page, 'Process')).toHaveValue(expected);
  });
}
