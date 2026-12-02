import { readFile, writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const annotation = await readFile(new URL('./fixtures/japanese-labels.bpmn', import.meta.url), 'utf8');
const collaboration = await readFile(new URL('./fixtures/collaboration.bpmn', import.meta.url), 'utf8');
const sample = Array.from({ length: 18 }, () => '資料ｶﾞカ 葛\u{E0100} 👩‍👩‍👧‍👧').join('&#10;');

test('platform SVG text bounds fit multiline annotation, edge and rotated pool labels', async ({ page }, testInfo) => {
  await page.goto('/');
  const measurements = [];
  const annotationXml = annotation.replace(/<text>[\s\S]*?<\/text>/, '<text>' + sample + '</text>');
  const poolXml = collaboration.replace(/<participant\b([^>]*?)name="[^"]*"/, '<participant$1name="' + sample + '"')
    .replace('<messageFlow id="Send"', '<messageFlow id="Send" name="' + sample + '"');
  for (const [name, xml] of [['multiline annotation', annotationXml], ['rotated pool and edge', poolXml]]) {
    await page.getByLabel('Open BPMN').setInputFiles({ name: name + '.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml) });
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    let report;
    await expect.poll(async () => {
      report = await page.getByTestId('diagram').locator('svg').evaluate(async (svg) => {
        await document.fonts.ready;
        const viewport = svg.viewBox.baseVal;
        const inverse = svg.getScreenCTM().inverse();
        const inside = (x, y) => x >= viewport.x - 0.5 && x <= viewport.x + viewport.width + 0.5 &&
          y >= viewport.y - 0.5 && y <= viewport.y + viewport.height + 0.5;
        const labels = [...svg.querySelectorAll('text')].filter((element) => element.querySelector('tspan')).map((element) => {
          const box = element.getBBox();
          const matrix = inverse.multiply(element.getScreenCTM());
          const corners = [[box.x, box.y], [box.x + box.width, box.y], [box.x, box.y + box.height], [box.x + box.width, box.y + box.height]]
            .map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix))
            .map(({ x, y }) => [x, y]);
          return { id: element.closest('[data-element]').dataset.element, lines: element.querySelectorAll('tspan').length,
            rotated: element.parentElement.getAttribute('transform')?.includes('rotate(-90)') ?? false,
            corners, fits: corners.every(([x, y]) => inside(x, y)), font: getComputedStyle(element).fontFamily };
        });
        return { viewport: [viewport.x, viewport.y, viewport.width, viewport.height], labels };
      });
      return report.labels.filter((label) => !label.fits).map((label) => label.id);
    }).toEqual([]);
    expect(report.labels.filter((label) => label.lines >= 18).length).toBeGreaterThan(0);
    if (name.startsWith('rotated')) {
      expect(report.labels.some((label) => label.rotated && label.lines >= 18)).toBe(true);
      expect(report.labels.some((label) => !label.rotated && label.lines >= 18)).toBe(true);
    }
    measurements.push({ name, ...report });
  }
  const output = testInfo.outputPath('platform-font-extents.json');
  await writeFile(output, JSON.stringify({ platform: process.platform, measurements }, null, 2));
  await testInfo.attach('platform font extents', { path: output, contentType: 'application/json' });
});
