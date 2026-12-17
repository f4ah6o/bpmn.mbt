// Generate review material from the pinned reference corpus only.
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { bpmn } from '../dist/bindings/js.mjs';

export async function evidence(browser, directory, file, source) {
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'NOTICE.txt'), [
    'BPMN MIWG reference models by BPMN MIWG contributors, CC BY 3.0',
    'https://creativecommons.org/licenses/by/3.0/',
    'https://github.com/bpmn-miwg/bpmn-miwg-test-suite/tree/4d7d9ffd33387613bf865d791c84c0c67ced03a3/Reference',
    'Re-serialized XML and PNG renderings by @f12o/bpmn. Self-run interchange tests.',
  ].join('\n'));
  const id = file.replace(/\.bpmn$/, '');
  const doc = bpmn.parse(source);
  await writeFile(join(directory, id + '-roundtrip.bpmn'), bpmn.stringify(doc));
  const page = await browser.newPage();
  try {
    await page.route('**/*', route => route.abort());
    for (const [i, key] of doc.diagramIds.entries()) {
      const svg = bpmn.renderSvgDetailed(doc, key);
      const png = await page.evaluate(async markup => {
        const image = new Image();
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup);
        await image.decode();
        const canvas = document.createElement('canvas');
        const box = new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement.viewBox.baseVal;
        const scale = Math.min(2, 8192 / Math.max(box.width, box.height));
        canvas.width = Math.ceil(box.width * scale);
        canvas.height = Math.ceil(box.height * scale);
        if (!canvas.width || !canvas.height) throw Error('Missing diagram bounds');
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL().split(',')[1];
      }, svg);
      await writeFile(join(directory, id + '-import.' + (i + 1) + '.png'), Buffer.from(png, 'base64'));
    }
  } finally {
    await page.close();
  }
}
