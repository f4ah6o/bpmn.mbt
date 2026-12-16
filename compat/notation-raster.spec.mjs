import { test, expect } from '@playwright/test';
import { bpmn } from '../dist/bindings/js.mjs';
import { notationCases } from './notation-cases.mjs';

// Viewer snapshots cover font rendering separately. Here compare the glyphs
// alone, including the ink inside shapes and outside connector endpoints.
async function raster({ source, regions }) {
  const dom = new DOMParser().parseFromString(source, 'image/svg+xml');
  const root = dom.documentElement;
  const [x, y, width, height] = root.getAttribute('viewBox').split(/[ ,]+/).map(Number);
  root.querySelectorAll('text').forEach(node => node.remove());
  root.setAttribute('width', String(width));
  root.setAttribute('height', String(height));
  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(dom));
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width);
  canvas.height = Math.ceil(height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0);
  const missing = [];
  for (const region of regions) {
    const pixels = ctx.getImageData(region.x - x - 2, region.y - y - 2, region.width + 4, region.height + 4).data;
    let ink = 0;
    for (let p = 0; p < pixels.length; p += 4) {
      if (pixels[p + 3] > 50 && pixels[p] < 180) ink++;
    }
    if (ink < 15) missing.push(region.id);
  }
  return { missing, data: canvas.toDataURL('image/png').split(',')[1] };
}

notationCases((title, run) => {
  test(title, async ({ page }, info) => {
    const sheets = run();
    const slug = title.split(' · ')[0].replace(/[^a-z]+/g, '-');
    for (const [index, {svg, regions}] of sheets.entries()) {
      const name = slug + '-' + index;
      await info.attach(name + '.svg', { body: Buffer.from(svg), contentType: 'image/svg+xml' });
      const { data, missing } = await page.evaluate(raster, { source: svg, regions });
      const png = Buffer.from(data, 'base64');
      await info.attach(name + '.png', { body: png, contentType: 'image/png' });
      expect(missing, 'Blank glyphs').toEqual([]);
      // A whole-sheet percentage tolerance could hide a small missing marker.
      expect(png).toMatchSnapshot(['chromium', name + '.png'], { threshold: 0.08, maxDiffPixels: 2 });
    }
  });
}, 'Chromium', bpmn);
