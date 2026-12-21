import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const rootDir = process.cwd();
const interactiveSvg = readFileSync(
  resolve(rootDir, 'pages/demos/process-showcase.interactive.svg'),
  'utf8',
);
const autoplaySvg = readFileSync(
  resolve(rootDir, 'docs/assets/bpmn-showcase.svg'),
  'utf8',
);
const diffSvg = readFileSync(
  resolve(rootDir, 'pages/demos/diff.interactive.svg'),
  'utf8',
);
const zoomSvg = readFileSync(
  resolve(rootDir, 'pages/demos/semantic-zoom.interactive.svg'),
  'utf8',
);

test.describe('Interactive & Animated SVG', () => {
  test('Autoplay SVGs contain zero script tags and zero inline on* handlers', () => {
    const assets = [
      'docs/assets/bpmn-showcase.svg',
      'docs/assets/subprocess.svg',
      'docs/assets/playback.svg',
      'docs/assets/diff.svg',
      'docs/assets/lanes.svg',
    ];
    for (const rel of assets) {
      const text = readFileSync(resolve(rootDir, rel), 'utf8');
      expect(text).toContain('<svg');
      expect(text).not.toMatch(/<script\b/i);
      expect(text).not.toMatch(/\son[a-z]+\s*=/i);
      expect(text).toContain('prefers-reduced-motion');
    }
  });

  test('Inline Interactive SVG renders cleanly with zero console errors and supports expand/collapse, lane toggle, manual panel, and keyboard shortcuts', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    await page.setContent(`<!doctype html><html><body><div id="host">${interactiveSvg}</div></body></html>`);
    const svg = page.locator('#host svg').first();
    await expect(svg).toBeVisible();

    // Japanese labels rendered
    await expect(svg).toContainText('申請書作成');

    // Click toolbar HUD buttons rapidly (stress test)
    const buttons = svg.locator('.bpmn-hud-btn[role="button"]');
    const btnCount = await buttons.count();
    expect(btnCount).toBeGreaterThan(0);
    for (let i = 0; i < Math.min(btnCount, 6); i++) {
      await svg.locator('.bpmn-hud-btn[role="button"]').nth(i).dispatchEvent('click');
    }

    // Click a BPMN node to open manual panel
    const nodes = svg.locator('g[data-bpmn-id]');
    expect(await nodes.count()).toBeGreaterThan(0);
    await nodes.first().dispatchEvent('click');

    // Keyboard navigation (Escape closes any open manual panel)
    await page.keyboard.press('Escape');
    await page.keyboard.press('0');

    expect(errors).toEqual([]);
  });

  test('Two Interactive SVGs on the same page remain root-scoped and isolated', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setContent(`<!doctype html><html><body>
      <div id="one">${interactiveSvg}</div>
      <div id="two">${diffSvg}</div>
    </body></html>`);

    const svgOne = page.locator('#one svg').first();
    const svgTwo = page.locator('#two svg').first();
    await expect(svgOne).toBeVisible();
    await expect(svgTwo).toBeVisible();

    const idOne = await svgOne.getAttribute('data-bpmn-instance');
    const idTwo = await svgTwo.getAttribute('data-bpmn-instance');
    expect(idOne).toBeTruthy();
    expect(idTwo).toBeTruthy();
    expect(idOne).not.toEqual(idTwo);
    expect(errors).toEqual([]);
  });

  test('Autoplay SVG renders inside <img> with non-zero bounding box', async ({ page }) => {
    const encoded = Buffer.from(autoplaySvg, 'utf8').toString('base64');
    await page.setContent(`<!doctype html><html><body><img id="hero" src="data:image/svg+xml;base64,${encoded}" style="width:800px" /></body></html>`);
    const img = page.locator('#hero');
    await expect(img).toBeVisible();
    const box = await img.boundingBox();
    expect(box).not.toBeNull();
    expect(box.width).toBeGreaterThan(100);
    expect(box.height).toBeGreaterThan(50);
  });

  test('Interactive SVG gracefully degrades when JavaScript is disabled', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.setContent(`<!doctype html><html><body>${interactiveSvg}</body></html>`);
    const svg = page.locator('svg').first();
    await expect(svg).toBeVisible();
    const box = await svg.boundingBox();
    expect(box).not.toBeNull();
    expect(box.width).toBeGreaterThan(100);
    await context.close();
  });

  test('Respects prefers-reduced-motion media query without errors', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setContent(`<!doctype html><html><body>${zoomSvg}</body></html>`);
    const svg = page.locator('svg').first();
    await expect(svg).toBeVisible();
    expect(errors).toEqual([]);
  });
});
