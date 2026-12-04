import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { bpmn } from '../dist/bindings/js.mjs';
import { validateBpmnWithJaxp } from './fixtures/validate-bpmn.mjs';

const fixture = await readFile(new URL('./fixtures/group-move-routes.bpmn', import.meta.url), 'utf8');
const fractionalFixture = await readFile(new URL('./fixtures/group-move-routes-fractional.bpmn', import.meta.url), 'utf8');
const schema = fileURLToPath(import.meta.resolve('bpmn-moddle/resources/bpmn/xsd/BPMN20.xsd'));
const authored = [[260, 175], [280, 175], [280, 95], [350, 95], [350, 200], [380, 200]];
const pointList = points => points.map(point => point.join(',')).join(' ');
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function openXml(page, name, xml) {
  await page.getByLabel('Open BPMN', { exact: true }).setInputFiles({
    name: name + '.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml),
  });
  await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
}

for (const operation of ['Shift+ArrowRight', 'pointer drag']) {
  test(`Modeler preserves a fractional authored route after ${operation}`, async ({ page }) => {
    await page.goto('/');
    await openXml(page, 'fractional-group-route', fractionalFixture);
    const stage = page.getByTestId('diagram');
    const group = id => stage.locator(`[data-element="${id}"]`).first();
    const list = page.getByRole('complementary', { name: 'Diagram elements' });
    const before = await downloadXml(page);
    const drawing = xml => bpmn.draw(bpmn.parse(xml), 'Diagram1');
    const original = drawing(before);
    const bounds = view => ['A', 'B'].map(id => view.shapes.find(shape => shape.id === id).bounds);
    const edge = view => view.edges.find(candidate => candidate.id === 'Route');
    const starting = bounds(original);
    const route = edge(original);
    expect(starting.map(box => box.x)).toEqual([250.1, 380.2]);
    expect(route.points).toHaveLength(6);
    await list.getByRole('button', { name: /^Review request/ }).click();
    await list.getByRole('button', { name: /^Archive decision/ }).click({ modifiers: ['Shift'] });
    await expect(page.getByText('2 selected', { exact: true })).toBeVisible();

    let dx = 20;
    let dy = 0;
    if (operation === 'pointer drag') {
      const box = await group('A').locator('rect').first().boundingBox();
      expect(box).not.toBeNull();
      const x = Math.round(box.x + box.width / 4);
      const y = Math.round(box.y + box.height / 2);
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 35, y + 20, { steps: 8 });
      await expect(group('A')).toHaveAttribute('transform', /^translate\(/);
      const preview = await group('A').getAttribute('transform');
      await expect(group('B')).toHaveAttribute('transform', preview);
      const [previewX, previewY] = preview.slice('translate('.length, -1).split(' ').map(Number);
      // Measure the SVG preview from the CSS-pixel drag, then account for
      // the free-drag anchor's existing integer commit before moving the group.
      dx = Math.round(starting[0].x + previewX) - starting[0].x;
      dy = Math.round(starting[0].y + previewY) - starting[0].y;
      expect(dx).toBeGreaterThan(0);
      expect(dy).toBeGreaterThan(0);
      expect(Number.isInteger(dx)).toBe(false);
      await page.mouse.up();
    } else {
      await stage.press(operation);
    }

    await expect(button(page, 'Undo')).toBeEnabled();
    await expect(page.getByRole('alert')).toHaveCount(0);
    const after = await downloadXml(page);
    const moved = drawing(after);
    const final = bounds(moved);
    const expectTranslated = (newBox, oldBox) => {
      if (operation === 'pointer drag') {
        expect(newBox.x).toBeCloseTo(oldBox.x + dx, 10);
        expect(newBox.y).toBeCloseTo(oldBox.y + dy, 10);
      } else {
        expect([newBox.x, newBox.y]).toEqual([oldBox.x + dx, oldBox.y + dy]);
      }
    };
    final.forEach((box, i) => {
      expectTranslated(box, starting[i]);
      expect([box.width, box.height]).toEqual([starting[i].width, starting[i].height]);
    });
    expect(final[0].x - starting[0].x).not.toBe(final[1].x - starting[1].x);
    const movedRoute = edge(moved);
    expect(movedRoute.points).toHaveLength(route.points.length);
    movedRoute.points.forEach((point, i) => expectTranslated(point, route.points[i]));
    expectTranslated(movedRoute.label_bounds, route.label_bounds);
    expect([movedRoute.label_bounds.width, movedRoute.label_bounds.height])
      .toEqual([route.label_bounds.width, route.label_bounds.height]);

    await button(page, 'Undo').click();
    await expect(button(page, 'Undo')).toBeDisabled();
    expect(await downloadXml(page)).toBe(before);
    await button(page, 'Redo').click();
    await expect(button(page, 'Redo')).toBeDisabled();
    expect(await downloadXml(page)).toBe(after);
  });
}

async function downloadXml(page) {
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'BPMN ↓').click()]);
  return readFile(await download.path(), 'utf8');
}

async function validateDownloadedXml(path, xml) {
  await writeFile(path, xml);
  const result = spawnSync('xmllint', ['--nonet', '--noout', '--schema', schema, path], { encoding: 'utf8' });
  if (result.error?.code === 'ENOENT') {
    expect(await validateBpmnWithJaxp(schema, path)).toBeUndefined();
  } else {
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
  }
}

for (const scenario of [
  { name: 'keyboard right', key: 'Shift+ArrowRight', delta: [20, 0], reverse: false },
  { name: 'keyboard up in reverse selection order', key: 'Shift+ArrowUp', delta: [0, -20], reverse: true },
  { name: 'pointer drop in reverse selection order', reverse: true },
  { name: 'keyboard right with a declared user task', key: 'Shift+ArrowRight', delta: [20, 0], typed: true },
]) {
  test(`Modeler preserves an authored task route after ${scenario.name}`, async ({ page }, info) => {
    const source = scenario.typed ? fixture.replace('<bpmn:userTask id="A"',
      '<bpmn:task xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="bpmn:tUserTask" id="A"') : fixture;
    if (scenario.typed) await validateDownloadedXml(info.outputPath('input.bpmn'), source);
    await page.goto('/');
    await openXml(page, 'group-route', source);
    const stage = page.getByTestId('diagram');
    const shape = id => stage.locator(`[data-element="${id}"] rect`).first();
    const route = id => stage.locator(`[data-element="${id}"] polyline`).first();
    const diagrams = page.getByRole('combobox', { name: 'Diagram', exact: true });
    const list = page.getByRole('complementary', { name: 'Diagram elements' });
    const a = list.getByRole('button', { name: /^Review request/ });
    const b = list.getByRole('button', { name: /^Archive decision/ });
    await expect(route('Route')).toHaveAttribute('points', pointList(authored));
    const before = await downloadXml(page);
    const [first, second] = scenario.reverse ? [b, a] : [a, b];
    await first.click();
    await second.click({ modifiers: ['Shift'] });
    await expect(page.getByText('2 selected', { exact: true })).toBeVisible();

    if (scenario.key) {
      await stage.press(scenario.key);
    } else {
      const box = await shape('A').boundingBox();
      expect(box).not.toBeNull();
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 35, y + 20, { steps: 8 });
      await page.mouse.up();
    }

    await expect(button(page, 'Undo')).toBeEnabled();
    const dx = Number(await shape('A').getAttribute('x')) - 150;
    const dy = Number(await shape('A').getAttribute('y')) - 140;
    if (scenario.delta) expect([dx, dy]).toEqual(scenario.delta);
    else {
      expect(dx).toBeGreaterThan(0);
      expect(dy).toBeGreaterThan(0);
    }
    const translated = authored.map(([x, y]) => [x + dx, y + dy]);
    async function expectMovedDiagram() {
      for (const [id, x, y] of [['A', 150 + dx, 140 + dy], ['B', 380 + dx, 165 + dy]]) {
        await expect(shape(id)).toHaveAttribute('x', String(x));
        await expect(shape(id)).toHaveAttribute('y', String(y));
      }
      for (const [id, cx, cy] of [['Start', 60, 175], ['End', 598, 200]]) {
        const event = stage.locator(`[data-element="${id}"] ellipse`).first();
        await expect(event).toHaveAttribute('cx', String(cx));
        await expect(event).toHaveAttribute('cy', String(cy));
      }
      await expect(route('Route')).toHaveAttribute('points', pointList(translated));
      await expect(route('ToReview')).toHaveAttribute('points', new RegExp(`^78,175 .* ${150 + dx},${175 + dy}$`));
      await expect(route('ToEnd')).toHaveAttribute('points', new RegExp(`^${495 + dx},${200 + dy} .* 580,200$`));
    }
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expectMovedDiagram();
    const after = await downloadXml(page);
    const exported = bpmn.parse(after);
    if (scenario.typed) {
      expect(exported.model.elements.find(element => element.id === 'A').type_name).toBe('bpmn:UserTask');
    }
    const edge = bpmn.draw(exported, 'Diagram1').edges.find(e => e.id === 'Route');
    expect(edge.points.map(({ x, y }) => [x, y])).toEqual(translated);
    expect(edge.label_bounds).toEqual({ x: 295 + dx, y: 72 + dy, width: 60, height: 18 });
    const processXml = xml => xml.match(/<bpmn:process\b[\s\S]+?<\/bpmn:process>/)[0];
    expect(processXml(after)).toBe(processXml(before));
    expect(bpmn.draw(exported, 'Alternate')).toEqual(bpmn.draw(bpmn.parse(before), 'Alternate'));

    await diagrams.selectOption('Alternate');
    await expect(route('Route')).toHaveAttribute('points', '230,385 405,385');
    await diagrams.selectOption('Diagram1');
    await button(page, 'Undo').click();
    await expect(button(page, 'Undo')).toBeDisabled();
    expect(await downloadXml(page)).toBe(before);
    await button(page, 'Redo').click();
    await expect(button(page, 'Redo')).toBeDisabled();
    await expectMovedDiagram();
    expect(await downloadXml(page)).toBe(after);

    await validateDownloadedXml(info.outputPath('moved.bpmn'), after);
    await openXml(page, 'group-route-reopened', after);
    await expectMovedDiagram();
    expect(await downloadXml(page)).toBe(after);
  });
}
