import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { subprocessRouteHeads } from './fixtures/subprocess-route-heads.mjs';

const fixture = await readFile(new URL('./fixtures/subprocess-growth.bpmn', import.meta.url), 'utf8');
const authorLabel = '<bpmndi:BPMNLabel><dc:Bounds x="198" y="181" width="064" height="18.0"/></bpmndi:BPMNLabel>';
const xml = fixture.replace('id="AC" sourceRef', 'id="AC" name="Review" sourceRef')
  .replace('<di:waypoint x="213" y="202"/>', '<di:waypoint x="213" y="202"/>' + authorLabel)
  .replace('  </bpmn:process>', '    <bpmn:sequenceFlow id="OutsideLoop" sourceRef="Outside" targetRef="Outside"/>\n  </bpmn:process>')
  .replace('<bpmndi:BPMNEdge id="External_di"', '<bpmndi:BPMNEdge id="OutsideLoop_di" bpmnElement="OutsideLoop">' +
    '<di:waypoint x="615" y="155"/><di:waypoint x="628" y="155"/><di:waypoint x="628" y="190"/><di:waypoint x="615" y="190"/>' +
    '</bpmndi:BPMNEdge><bpmndi:BPMNEdge id="External_di"')
  .replace('id="A_other" bpmnElement="A"><dc:Bounds x="730" y="120" width="80" height="42"/></bpmndi:BPMNShape>',
    'id="A_other" bpmnElement="A"><dc:Bounds x="730" y="120" width="80" height="42"/></bpmndi:BPMNShape>' +
    '<bpmndi:BPMNShape id="C_other" bpmnElement="C"><dc:Bounds x="833" y="180" width="75" height="42"/></bpmndi:BPMNShape>' +
    '<bpmndi:BPMNEdge id="AC_other" bpmnElement="AC"><di:waypoint x="810" y="141"/><di:waypoint x="833" y="201"/></bpmndi:BPMNEdge>');

const routes = {
  UC: [[210, 150], [210, 165], [250, 165], [250, 180]],
  AC: [[190, 141], [200, 141], [200, 202], [213, 202]],
  External: [[320, 175], [550, 175]],
};
const translate = points => points.map(([x, y]) => [x + 40, y + 20]);
const pointList = points => points.map(point => point.join(',')).join(' ');
const waypointXml = points => points.map(([x, y]) => `<di:waypoint x="${x}" y="${y}"/>`).join('');
const crossing = [[360, 195], [455, 195], [455, 172.5], [550, 172.5]];
const legacyUC = [[320, 152.5], [344, 152.5], [344, 111], [229, 111], [229, 221], [253, 221]];
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function downloadXml(page) {
  const pending = page.waitForEvent('download');
  await button(page, 'BPMN ↓').click();
  return readFile(await (await pending).path(), 'utf8');
}

async function openXml(page, name, source) {
  await page.getByLabel('Open BPMN', { exact: true }).setInputFiles({
    name: name + '.bpmn', mimeType: 'application/xml', buffer: Buffer.from(source),
  });
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

const routeHeads = subprocessRouteHeads(fixture);
// The standard typed flow is a Workbench case. The pinned bpmn-js does not import it.
for (const name of ['typed-flow', 'typed-edge', 'typed-shape', 'typed-frame', 'foreign-edge', 'foreign-shape']) {
  test(`Inspector Move handles ${name} in Workbench`, async ({ page }) => {
    await page.goto('/');
    await openXml(page, name, routeHeads[name]);
    const stage = page.getByTestId('diagram');
    const frame = stage.locator('[data-element="S"] rect').first();
    const route = stage.locator('[data-element="UC"] polyline').first();
    await expect(route).toHaveAttribute('points', pointList(routes.UC));

    await page.getByRole('complementary', { name: 'Diagram elements' })
      .getByRole('button', { name: /^Expanded subprocess/ }).click();
    await page.getByText('Size and position', { exact: true }).click();
    await page.getByRole('spinbutton', { name: 'X', exact: true }).fill('120');
    await page.getByRole('spinbutton', { name: 'Y', exact: true }).fill('100');
    await button(page, 'Move').click();

    const expected = name.startsWith('typed-') ? translate(routes.UC) : legacyUC;
    await expect(frame).toHaveAttribute('x', '120');
    await expect(frame).toHaveAttribute('y', '100');
    await expect(route).toHaveAttribute('points', pointList(expected));
    await expect(page.getByRole('alert')).toHaveCount(0);
    await button(page, 'Undo').click();
    await expect(route).toHaveAttribute('points', pointList(routes.UC));
    await button(page, 'Redo').click();
    await expect(route).toHaveAttribute('points', pointList(expected));
  });
}

test('Inspector Move translates both authored subprocess routes in the active diagram', async ({ page }) => {
  await page.goto('/');
  await openXml(page, 'subprocess-growth', xml);
  const before = await downloadXml(page);
  const stage = page.getByTestId('diagram');
  const outline = id => stage.locator(`[data-element="${id}"] rect`).first();
  const route = id => stage.locator(`[data-element="${id}"] polyline`).first();
  const diagram = page.getByRole('combobox', { name: 'Diagram', exact: true });
  await expect(diagram).toHaveValue('D');
  await expect(outline('S')).toHaveAttribute('x', '80');
  await expect(outline('S')).toHaveAttribute('y', '80');
  for (const [id, points] of Object.entries(routes)) {
    await expect(route(id)).toHaveAttribute('points', pointList(points));
  }

  await page.getByRole('complementary', { name: 'Diagram elements' })
    .getByRole('button', { name: /^Expanded subprocess/ }).click();
  await page.getByText('Size and position', { exact: true }).click();
  await page.getByRole('spinbutton', { name: 'X', exact: true }).fill('120');
  await page.getByRole('spinbutton', { name: 'Y', exact: true }).fill('100');
  await button(page, 'Move').click();
  await expect(page.getByRole('alert')).toHaveCount(0);

  async function expectMovedDiagram() {
    for (const [id, x, y] of [['S', 120, 100], ['A', 150, 140], ['C', 253, 200], ['U', 245, 135]]) {
      await expect(outline(id)).toHaveAttribute('x', String(x));
      await expect(outline(id)).toHaveAttribute('y', String(y));
    }
    await expect(outline('S')).toHaveAttribute('width', '240');
    await expect(outline('S')).toHaveAttribute('height', '190');
    await expect(route('UC')).toHaveAttribute('points', pointList(translate(routes.UC)));
    await expect(route('AC')).toHaveAttribute('points', pointList(translate(routes.AC)));
    await expect(route('External')).toHaveAttribute('points', pointList(crossing));
  }

  await expectMovedDiagram();
  const after = await downloadXml(page);
  const expected = before
    .replace('x="80" y="80" width="240"', 'x="120" y="100" width="240"')
    .replace('x="110" y="120" width="80"', 'x="150" y="140" width="80"')
    .replace('x="213" y="180" width="75"', 'x="253" y="200" width="75"')
    .replace('x="205" y="115" width="75"', 'x="245" y="135" width="75"')
    .replace(waypointXml(routes.UC), waypointXml(translate(routes.UC)))
    .replace(waypointXml(routes.AC), waypointXml(translate(routes.AC)))
    .replace(authorLabel, authorLabel.replace('x="198" y="181"', 'x="238" y="201"'))
    .replace(waypointXml(routes.External),
      '<di:waypoint x="360" y="195"/>' +
      '<di:waypoint xmlns:di="http://www.omg.org/spec/DD/20100524/DI" x="455" y="195"/>' +
      '<di:waypoint xmlns:di="http://www.omg.org/spec/DD/20100524/DI" x="455" y="172.5"/>' +
      '<di:waypoint x="550" y="172.5"/>');
  expect(after).toBe(expected);
  await diagram.selectOption('Alternate');
  await expect(outline('S')).toHaveAttribute('x', '700');
  await expect(route('AC')).toHaveAttribute('points', '810,141 833,201');
  await diagram.selectOption('D');
  await button(page, 'Undo').click();
  expect(await downloadXml(page)).toBe(before);
  await expect(button(page, 'Undo')).toBeDisabled();
  await button(page, 'Redo').click();
  expect(await downloadXml(page)).toBe(after);

  await openXml(page, 'moved-subprocess', after);
  await expectMovedDiagram();
  expect(await downloadXml(page)).toBe(after);
});
