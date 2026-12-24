import { test, expect } from '@playwright/test';

test('compiles external schemas in a browser worker using only catalog contents', async ({ page, baseURL }) => {
  const requested = [];
  const local = new Set(['schema', 'xsd', 'schema-compile', 'api', 'js', 'view-comparison', 'view-tools', 'procedure-xml', 'core', 'linked',
    'imports', 'imports.external', 'imports.xsd', 'imports.wsdl', 'imports.policy'].map(name => '/' + name + '.mjs'));
  const wasm = new Set(['/index-browser.mjs', '/xmllint-browser.mjs', '/xmllint.wasm']);
  await page.route('**/*', route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== new URL(baseURL).origin) {
      requested.push(origin);
      return route.abort();
    }
    if (pathname === '/') return route.fulfill({
      contentType: 'text/html',
      body: '<script type="importmap">{"imports":{"xmllint-wasm":"/index-browser.mjs"}}</script>',
    });
    if (!local.has(pathname) && !wasm.has(pathname)) return route.abort();
    return route.fulfill({
      path: (local.has(pathname) ? 'dist/bindings' : 'node_modules/xmllint-wasm') + pathname,
      contentType: pathname.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
    });
  });
  await page.goto('/');
  const results = await page.evaluate(async () => {
    const { validateModel } = await import('/schema.mjs');
    const { bpmn } = await import('/js.mjs');
    const xsd = 'http://www.w3.org/2001/XMLSchema';
    const url = 'https://catalog.invalid/include.xsd';
    const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:root">
      <import namespace="urn:msg" location="main.xsd" importType="${xsd}"/>
    </definitions>`;
    const check = value => validateModel(bpmn, { xml }, { imports: {
      'main.xsd': `<xs:schema xmlns:xs="${xsd}" targetNamespace="urn:msg"><xs:include schemaLocation="${url}"/></xs:schema>`,
      [url]: `<xs:schema xmlns:xs="${xsd}"><xs:element name="n" type="xs:int" default="${value}"/></xs:schema>`,
    } });
    const ok = await check('5'), bad = await check('invalid');
    const { validateImports } = await import('/imports.mjs');
    const language = 'http://schemas.xmlsoap.org/wsdl/';
    const policy = 'http://www.w3.org/ns/ws-policy';
    const policyURL = 'https://catalog.invalid/rules.xml';
    const contract = xml.replace('main.xsd', 'service.wsdl').replace(xsd, language);
    const files = { 'service.wsdl': `<definitions xmlns="${language}" targetNamespace="urn:msg">
      <PolicyReference xmlns="${policy}" URI="${policyURL}"/>
    </definitions>` };
    const missing = validateImports(contract, files);
    const supplied = validateImports(contract, { ...files, [policyURL]: `<Policy xmlns="${policy}"/>` });
    return [ok.valid, bad.valid, bad.diagnostics.some(d => d.code === 'xsd-compile' && d.location === url),
      missing.some(d => d.code === 'ws-policy-reference'), supplied.length];
  });
  expect(results).toEqual([true, false, true, true, 0]);
  expect(requested).toEqual([]);
});
