import { expect, test } from '@playwright/test';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const fixture = (name) => fileURLToPath(new URL('./fixtures/' + name + '.bpmn', import.meta.url));
const font = import.meta.resolve('@fontsource/noto-sans-jp/400.css');
const baseline = (name) => ['ubuntu-24.04-x64', name + '.png'];

test.use({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  colorScheme: 'light',
  locale: 'en-US',
  timezoneId: 'UTC',
});

async function openViewer(page, name, diagram, variant = false) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Viewer', exact: true }).click();
  const xml = await readFile(fixture(name), 'utf8');
  await page.getByLabel('Open BPMN').setInputFiles({
    name: name + '.bpmn',
    mimeType: 'application/xml',
    buffer: Buffer.from(variant ? xml.replace('資料を再確認&#10;承認後', '資料を&#10;再確認承認後') : xml),
  });
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  if (diagram) await page.getByLabel('Diagram', { exact: true }).selectOption(diagram);
  const region = page.getByTestId('diagram');
  const svg = region.locator('svg');
  await expect(svg.locator('[data-element]').first()).toBeVisible();
  await page.addStyleTag({ url: '/@fs' + fileURLToPath(font) });
  await page.addStyleTag({ content: '.stage svg { font-family: "Noto Sans JP", sans-serif; }' });
  await svg.evaluate(async (node) => {
    const text = node.textContent || 'BPMN';
    const faces = await document.fonts.load('12px "Noto Sans JP"', text);
    if (!faces.length) throw new Error('Noto Sans JP did not load');
    await document.fonts.ready;
  });
  return region;
}

for (const [name, diagram, snapshot] of [
  ['japanese-labels', undefined, 'japanese-labels'],
  ['collaboration', undefined, 'collaboration'],
  ['notation', 'Diagram_P', 'notation-process'],
  ['notation', 'Diagram_C', 'notation-conversation'],
  ['notation', 'Diagram_Ch', 'notation-choreography'],
]) {
  test(`Viewer snapshot: ${snapshot}`, async ({ page }) => {
    const region = await openViewer(page, name, diagram);
    await expect(region).toHaveScreenshot(baseline(snapshot), { animations: 'disabled', threshold: 0.05 });
  });
}

test('one altered line break produces expected, actual, and diff images', async ({ page }, testInfo) => {
  test.skip(process.env.VERIFY_VIEWER_DIFF !== '1', 'CI artifact probe');
  const region = await openViewer(page, 'japanese-labels', undefined, true);
  await expect(
    expect(region).toHaveScreenshot(baseline('japanese-labels'), { animations: 'disabled', threshold: 0.05, timeout: 2000 }),
  ).rejects.toThrow(/pixels?.*different/);
  for (const kind of ['expected', 'actual', 'diff']) {
    const image = await stat(testInfo.outputPath('ubuntu-24.04-x64', `japanese-labels-${kind}.png`));
    expect(image.size).toBeGreaterThan(0);
  }
});
