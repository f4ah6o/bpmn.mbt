import { test, expect } from '@playwright/test';

test('schema validation runs in a browser worker without fetching remote XSDs', async ({ page }) => {
  const files = new Map([
    ['/schema.mjs', 'dist/bindings/schema.mjs'],
    ['/xsd.mjs', 'dist/bindings/xsd.mjs'],
    ['/index-browser.mjs', 'node_modules/xmllint-wasm/index-browser.mjs'],
    ['/xmllint-browser.mjs', 'node_modules/xmllint-wasm/xmllint-browser.mjs'],
    ['/xmllint.wasm', 'node_modules/xmllint-wasm/xmllint.wasm'],
  ]);
  await page.route('**/*', route => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/') return route.fulfill({
      contentType: 'text/html',
      body: '<script type="importmap">{"imports":{"xmllint-wasm":"/index-browser.mjs"}}</script>',
    });
    const path = files.get(pathname);
    if (!path) return route.abort();
    return route.fulfill({ path, contentType: path.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' });
  });
  await page.goto('/');
  const results = await page.evaluate(async () => {
    const { validateSchema } = await import('/schema.mjs');
    const xml = '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test"/>';
    return [(await validateSchema({ xml })).valid, (await validateSchema({ xml: '<other/>' })).valid];
  });
  expect(results).toEqual([true, false]);
});
