import { test, expect } from '@playwright/test';
import { bpmn } from '../dist/bindings/js.mjs';
import { notationCases } from './notation-cases.mjs';

// Exercise the same structured assertions, then decode each sheet as a
// standalone browser image. Attach the actual result for visual review.
notationCases((title, run) => {
  test(title, async ({ page }, info) => {
    const sheets = [];
    try {
      capture = sheets;
      run();
    } finally { capture = undefined; }
    expect(sheets.length).toBeGreaterThan(0);
    for (const [index, {svg, regions}] of sheets.entries()) {
      const blank = await page.evaluate(async ({source, regions}) => {
        const dom = new DOMParser().parseFromString(source, 'image/svg+xml');
        const [x, y, width, height] = dom.documentElement.getAttribute('viewBox').split(/[ ,]+/).map(Number);
        const image = new Image();
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source);
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(width);
        canvas.height = Math.ceil(height);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(image, 0, 0, width, height);
        const missing = [];
        for (const region of regions) {
          const pixels = ctx.getImageData(region.x - x, region.y - y, region.width, region.height).data;
          let ink = 0;
          for (let p = 0; p < pixels.length; p += 4) {
            if (pixels[p + 3] > 50 && pixels[p] < 180) ink++;
          }
          if (ink < 15) missing.push(region.id);
        }
        return missing;
      }, { source: svg, regions });
      await info.attach('sheet-' + index + '.svg', { body: Buffer.from(svg), contentType: 'image/svg+xml' });
      expect(blank).toEqual([]);
    }
  });
}, 'Chromium', { ...bpmn, capture(svg, regions) { capture.push({svg, regions}); } });
let capture;
