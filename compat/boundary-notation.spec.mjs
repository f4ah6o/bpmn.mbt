import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { bpmn } from '../dist/bindings/js.mjs';
import {
  boundaryChoreographySource, choreographyBands, typedChoreography,
  boundaryNotationCases, boundaryNotationSource,
  boundaryParentNotationCases, boundaryParentNotationSource, boundaryRings,
} from './fixtures/boundary-notation.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const ringAttributes = ['cx', 'cy', 'rx', 'ry', 'fill', 'stroke-width', 'stroke-dasharray'];

async function download(page, label, filename) {
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, label).click()]);
  expect(file.suggestedFilename()).toBe(filename);
  return readFile(await file.path());
}

for (const [name, options] of [
  ['direct-choreography', {}],
  ['typed-choreography', typedChoreography],
]) {
  test(`Viewer shows both solid BoundaryEvent rings and authored participant bands · ${name}`, async ({ page }) => {
    const source = boundaryChoreographySource(options);
    await page.goto('/');
    await page.getByLabel('Open BPMN', { exact: true }).setInputFiles({
      name: name + '.bpmn', mimeType: 'application/xml', buffer: Buffer.from(source),
    });
    await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
    await button(page, 'Viewer').click();

    const rings = page.locator(boundaryRings);
    await expect(rings).toHaveCount(2);
    expect(await rings.evaluateAll(elements => elements.map(element => [
      element.getAttribute('stroke-dasharray'), getComputedStyle(element).strokeDasharray,
    ]))).toEqual([[null, 'none'], [null, 'none']]);

    const bands = page.locator('[data-kind="participant-band"] > rect');
    await expect(bands).toHaveCount(4);
    expect(await bands.evaluateAll(rects => rects.map(rect => [
      rect.parentElement.getAttribute('data-element'),
      ...['x', 'y', 'width', 'height'].map(attribute => Number(rect.getAttribute(attribute))),
    ]))).toEqual(choreographyBands);
  });
}

const cases = [
  ...boundaryNotationCases.map(([name, value, dashed]) =>
    [name, () => boundaryNotationSource(bpmn, value), dashed]),
  ...boundaryParentNotationCases.map(([name, options]) =>
    [name, () => boundaryParentNotationSource(bpmn, options), false]),
];

for (const [name, makeSource, dashed] of cases) {
  test(`Workbench shows and downloads both BoundaryEvent rings · ${name}`, async ({ page }) => {
    const source = makeSource();
    const ordinary = Buffer.from(source);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Request intake', exact: true })).toBeVisible();
    await page.getByLabel('Open BPMN', { exact: true }).setInputFiles({
      name: name + '.bpmn', mimeType: 'application/xml', buffer: Buffer.from(source),
    });
    await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();

    const rings = page.locator(boundaryRings);
    await button(page, 'Viewer').click();
    await expect(rings).toHaveCount(2);
    const viewer = await rings.evaluateAll((elements, attrs) => (
      elements.map(element => attrs.map(attr => element.getAttribute(attr)))
    ), ringAttributes);
    const expectedDash = dashed ? '5 3' : null;
    expect(viewer.map(attributes => attributes.at(-1))).toEqual([expectedDash, expectedDash]);
    expect(await rings.evaluateAll(elements => elements.map(element => getComputedStyle(element).strokeDasharray)))
      .toEqual(Array(2).fill(dashed ? '5px, 3px' : 'none'));

    await button(page, 'Modeler').click();
    await expect(rings).toHaveCount(2);
    expect(await rings.evaluateAll((elements, attrs) => (
      elements.map(element => attrs.map(attr => element.getAttribute(attr)))
    ), ringAttributes)).toEqual(viewer);
    expect(await rings.evaluateAll(elements => elements.map(element => getComputedStyle(element).strokeDasharray)))
      .toEqual(Array(2).fill(dashed ? '5px, 3px' : 'none'));

    const svg = await download(page, 'SVG ↓', name + '.svg');
    const exported = await page.evaluate(({ svg, selector, attrs }) => {
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      return Array.from(doc.querySelectorAll(selector), element => attrs.map(attr => element.getAttribute(attr)));
    }, { svg: svg.toString(), selector: boundaryRings, attrs: ringAttributes });
    expect(exported).toEqual(viewer);
    expect(await download(page, 'BPMN ↓', name + '.bpmn')).toEqual(ordinary);
    await expect(button(page, 'Undo')).toBeDisabled();
    await expect(button(page, 'Redo')).toBeDisabled();
  });
}
