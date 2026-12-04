import { expect, test } from '@playwright/test';
import { execFile, spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { bpmn } from '../dist/bindings/js.mjs';
import { documentation, legacyDocumentation, withDocumentationQNames } from './fixtures/documentation-qnames.mjs';

const intake = new URL('./fixtures/intake.bpmn', import.meta.url);
const previewExportLabel = 'Save BPMN with preview layout';
const modelNamespace = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const xsiNamespace = 'http://www.w3.org/2001/XMLSchema-instance';

async function openXml(page, name, contents) {
  await page.getByLabel('Open BPMN').setInputFiles({
    name: `${name}.bpmn`, mimeType: 'application/xml', buffer: Buffer.from(contents),
  });
  await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
}

async function downloadBpmn(page, label, path) {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: label, exact: true }).click();
  const file = await pending;
  if (path) await file.saveAs(path);
  return { name: file.suggestedFilename(), bytes: await readFile(path ?? await file.path()) };
}

async function expectExistingBpmnDownloads(page, name, xml) {
  const source = bpmn.parse(xml);
  expect(await downloadBpmn(page, 'BPMN ↓')).toEqual({ name: `${name}.bpmn`, bytes: Buffer.from(source.xml) });
  expect(await downloadBpmn(page, 'Interoperable BPMN ↓')).toEqual({
    name: `${name}.interoperable.bpmn`, bytes: Buffer.from(bpmn.stringifyInteroperable(source)),
  });
}

function expectValidBpmn(artifacts, info) {
  const schema = fileURLToPath(import.meta.resolve('bpmn-moddle/resources/bpmn/xsd/BPMN20.xsd'));
  for (const bytes of artifacts) {
    const validation = spawnSync('xmllint', ['--nonet', '--noout', '--schema', schema, '-'], { input: bytes, encoding: 'utf8' });
    if (validation.error?.code === 'ENOENT') {
      info.annotations.push({ type: 'XSD validation unavailable', description: 'xmllint is required to validate the BPMN bytes.' });
      break;
    }
    expect(validation.error).toBeUndefined();
    expect(validation.status, validation.stderr).toBe(0);
  }
}

for (const [filename, options] of [
  ['intake.bpmn', { process: 'Intake', start: 'Received', gateway: 'Decision', flow: 'ToApprove' }],
  ['parallel.bpmn', { process: 'Process', start: 'Start', trigger: 'Catch' }],
]) {
  test('compares sequence-flow trace with upstream · ' + filename, async ({ page }, testInfo) => {
    const xml = await readFile(new URL('./fixtures/' + filename, import.meta.url), 'utf8');
    const doc = bpmn.layout(bpmn.parse(xml));
    const simulator = bpmn.createSimulator(doc, options.process, options.start);
    let state = simulator.state();
    for (let step = 0; state.tokens.length && step < 40; step++) {
      const token = state.tokens[0];
      state = simulator.step({
        serial: token.serial,
        choice: token.at === options.gateway ? options.flow : undefined,
        trigger: token.at === options.trigger,
      });
      if (state.diagnostics[0]?.code === 'simulation-join') {
        const other = state.tokens.find(t => t.at !== token.at);
        if (!other) break;
        state = simulator.step({ serial: other.serial, trigger: other.at === options.trigger });
      }
    }
    expect(state.tokens).toEqual([]);
    const local = state.transitions.flatMap((transition) => transition.via ? [transition.via] : []);
    simulator.dispose();

    await page.goto('/compat.html');
    await page.waitForFunction(() => typeof window.runUpstream === 'function');
    const upstream = await page.evaluate(([xml, options]) => window.runUpstream(xml, options), [doc.xml, options]);
    await expect(page.locator('.bjs-powered-by')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('upstream-' + filename + '.png'), animations: 'disabled' });
    // Independent parallel paths may interleave differently. Compare the
    // transitions taken on each branch and the order of the shared prefix/suffix.
    if (filename === 'parallel.bpmn') {
      expect(upstream[0]).toBe(local[0]);
      expect(upstream.at(-1)).toBe(local.at(-1));
      expect([...upstream].sort()).toEqual([...local].sort());
    } else expect(upstream).toEqual(local);
  });
}

test('downloaded preview DI yields the same elements, bounds, waypoints and endpoints in both viewers', async ({ page }, info) => {
  const xml = await readFile(intake, 'utf8');
  const source = bpmn.parse(xml);
  const doc = bpmn.layout(source);
  const local = bpmn.draw(doc);
  const artifact = info.outputPath('intake.preview-layout.bpmn');
  await page.goto('/');
  await page.getByLabel('Open BPMN').setInputFiles(fileURLToPath(intake));
  await expect(page.getByRole('heading', { name: 'intake', exact: true })).toBeVisible();
  await expect(page.getByText('7 shapes · 6 connections', { exact: true })).toBeVisible();
  const canvasElements = page.getByTestId('diagram').locator('.stage-drawing [data-element]');
  const visibleIds = () => canvasElements.evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-element')).sort());
  const download = (name, path) => downloadBpmn(page, name, path);

  const elements = page.getByRole('complementary', { name: 'Diagram elements' });
  const review = elements.getByRole('button', { name: /Review request/ });
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  await review.click();
  await page.keyboard.press('F2');
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  await expect(name).toBeFocused();
  await name.fill('Review draft');
  await name.press('Enter');
  await undo.click();
  await review.click();
  await expect(undo).toBeDisabled();
  await expect(redo).toBeEnabled();

  await expect(canvasElements).toHaveCount(13);
  const originalIds = await visibleIds();
  const regular = await download('BPMN ↓');
  const semantic = await download('Interoperable BPMN ↓');
  expect(regular.name).toBe('intake.bpmn');
  expect(regular.bytes).toEqual(Buffer.from(source.xml));
  expect(semantic.name).toBe('intake.interoperable.bpmn');
  expect(semantic.bytes).toEqual(Buffer.from(bpmn.stringifyInteroperable(source)));
  expect(bpmn.parse(semantic.bytes.toString()).diagramIds).toEqual([]);
  const exported = await download(previewExportLabel, artifact);
  expect(exported.name).toBe('intake.preview-layout.bpmn');
  await info.attach(exported.name, { path: artifact, contentType: 'application/xml' });
  expect(exported.bytes).toEqual(Buffer.from(bpmn.stringifyInteroperable(doc)));

  await expect(review).toHaveAttribute('aria-pressed', 'true');
  await expect(undo).toBeDisabled();
  await expect(redo).toBeEnabled();
  expect(await download('BPMN ↓')).toEqual(regular);
  expect(await download('Interoperable BPMN ↓')).toEqual(semantic);
  await redo.click();
  await expect(elements.getByRole('button', { name: /Review draft/ })).toBeVisible();

  expectValidBpmn([Buffer.from(xml), exported.bytes], info);

  const discard = page.waitForEvent('dialog').then(async dialog => {
    const message = dialog.message();
    await dialog.accept();
    expect(dialog.type()).toBe('confirm');
    expect(message).toContain('discard them and continue with Open');
  });
  await Promise.all([
    discard,
    page.getByLabel('Open BPMN').setInputFiles({ name: exported.name, mimeType: 'application/xml', buffer: exported.bytes }),
  ]);
  await expect(page.getByRole('heading', { name: 'intake.preview-layout', exact: true })).toBeVisible();
  await expect(page.getByText('7 shapes · 6 connections', { exact: true })).toBeVisible();
  await expect(canvasElements).toHaveCount(13);
  expect(await visibleIds()).toEqual(originalIds);
  await expect(page.getByRole('button', { name: previewExportLabel, exact: true })).toHaveCount(0);
  expect((await download('BPMN ↓')).bytes).toEqual(exported.bytes);

  await page.goto('/compat.html');
  await page.waitForFunction(() => typeof window.inspectUpstream === 'function');
  await expect(page.evaluate(xml => window.inspectUpstream(xml), semantic.bytes.toString())).rejects.toThrow('no diagram to display');
  const external = await page.evaluate(xml => window.inspectUpstream(xml, undefined, true), exported.bytes.toString());
  expect(external).toMatchObject({
    warnings: [], diagramIds: ['Intake_diagram'], diagramId: 'Intake_diagram', planeId: 'Intake_plane', processId: 'Intake',
  });
  const localBounds = local.shapes.map(s => ({ id: s.id, bounds: [s.bounds.x, s.bounds.y, s.bounds.width, s.bounds.height] }));
  const localEdges = local.edges.map(e => ({
    id: e.id, source_id: e.source_id, target_id: e.target_id, points: e.points.map(p => [p.x, p.y]),
  }));
  expect(localBounds).toHaveLength(7);
  expect(localEdges).toHaveLength(6);
  expect(localEdges.flatMap(edge => edge.points)).toHaveLength(21);
  expect(external.elements.map(e => e.id).sort()).toEqual(originalIds);
  for (const element of [...localBounds, ...localEdges]) {
    expect(external.elements.find(e => e.id === element.id)).toMatchObject(element);
  }
  await expect(page.locator('.bjs-powered-by')).toBeVisible();
  const { PNG } = await import('pngjs');
  const { default: pixelmatch } = await import('pixelmatch');
  const { writeFile } = await import('node:fs/promises');
  const upstream = PNG.sync.read(await page.locator('#oracle').screenshot({path:info.outputPath('upstream.png')}));
  await page.evaluate(svg => {
    const local = document.createElement('div');
    local.id = 'local';
    local.style.height='640px';
    local.innerHTML=svg;
    const root=local.querySelector('svg');
    const {x,y,width,height} = window.oracleViewbox;
    root.setAttribute('viewBox',[x,y,width,height].join(' '));
    root.setAttribute('preserveAspectRatio','none');
    root.setAttribute('width','100%');
    root.setAttribute('height','100%');
    document.body.append(local);
  },bpmn.renderSvg(doc));
  const ours = PNG.sync.read(await page.locator('#local').screenshot({path:info.outputPath('local.png')}));
  const delta = new PNG({width:ours.width,height:ours.height});
  const pixels = pixelmatch(upstream.data,ours.data,delta.data,ours.width,ours.height);
  await writeFile(info.outputPath('viewer-difference.png'),PNG.sync.write(delta));
  await writeFile(info.outputPath('viewer-metrics.json'),JSON.stringify({pixels,total:ours.width*ours.height}));
});

test('preview layout download preserves documentation QNames and normalizes real flow references', async ({ page }, info) => {
  const xml = withDocumentationQNames(await readFile(intake, 'utf8'));
  const source = bpmn.parse(xml);
  const layout = bpmn.layout(source);
  const local = bpmn.draw(layout);
  await page.goto('/');
  await openXml(page, 'documentation', xml);
  await expect(page.getByText('7 shapes · 6 connections', { exact: true })).toBeVisible();
  const review = page.getByRole('complementary', { name: 'Diagram elements' }).getByRole('button', { name: /Review request/ });
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  await review.click();
  await page.keyboard.press('F2');
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  await name.fill('Review draft');
  await name.press('Enter');
  await undo.click();
  await review.click();

  const regular = await downloadBpmn(page, 'BPMN ↓');
  const legacy = await downloadBpmn(page, 'Interoperable BPMN ↓');
  const copy = await downloadBpmn(page, previewExportLabel);
  expect(copy.name).toBe('documentation.preview-layout.bpmn');
  expectValidBpmn([Buffer.from(xml), regular.bytes, legacy.bytes, copy.bytes], info);
  expect(regular.bytes).toEqual(Buffer.from(source.xml));
  expect(regular.bytes.toString()).toContain(documentation);
  expect(regular.bytes.toString()).toContain('messageRef="flow:Request"');
  expect(regular.bytes.toString()).toContain('<bpmn:outgoing>flow:ToDecision</bpmn:outgoing>');
  expect(legacy.bytes.toString()).toContain(legacyDocumentation);
  expect(copy.bytes.toString()).toContain(documentation);
  for (const { bytes } of [legacy, copy]) {
    expect(bytes.toString()).toContain('messageRef="Request"');
    expect(bytes.toString()).toContain('<bpmn:outgoing>ToDecision</bpmn:outgoing>');
  }
  expect(bpmn.parse(regular.bytes.toString()).diagramIds).toEqual([]);
  expect(bpmn.parse(legacy.bytes.toString()).diagramIds).toEqual([]);
  expect(await downloadBpmn(page, 'BPMN ↓')).toEqual(regular);
  expect(await downloadBpmn(page, 'Interoperable BPMN ↓')).toEqual(legacy);
  await expect(review).toHaveAttribute('aria-pressed', 'true');
  await expect(undo).toBeDisabled();
  await expect(redo).toBeEnabled();
  await redo.click();
  expect((await downloadBpmn(page, 'BPMN ↓')).bytes.toString()).toContain('name="Review draft"');
  await undo.click();
  expect(await downloadBpmn(page, 'BPMN ↓')).toEqual(regular);

  await page.goto('/compat.html');
  await page.waitForFunction(() => typeof window.inspectUpstream === 'function');
  const inspect = (xml) => page.evaluate(xml => window.inspectUpstream(xml, undefined, true), xml);
  const external = await inspect(copy.bytes.toString());
  const legacyLayout = await inspect(bpmn.stringifyInteroperable(layout));
  expect(legacyLayout.warnings).toEqual([expect.stringContaining('unrecognized element <bpmn:relationship>')]);
  expect(external.warnings).toEqual(legacyLayout.warnings);
  expect(external).toMatchObject({
    diagramIds: ['Intake_diagram'], diagramId: 'Intake_diagram', planeId: 'Intake_plane', processId: 'Intake',
  });
  const shapes = local.shapes.map(s => ({ id: s.id, bounds: [s.bounds.x, s.bounds.y, s.bounds.width, s.bounds.height] }));
  const edges = local.edges.map(e => ({
    id: e.id, source_id: e.source_id, target_id: e.target_id, points: e.points.map(p => [p.x, p.y]),
  }));
  expect(shapes).toHaveLength(7);
  expect(edges).toHaveLength(6);
  expect(external.elements.map(e => e.id).sort()).toEqual([...shapes, ...edges].map(e => e.id).sort());
  for (const element of [...shapes, ...edges]) {
    expect(external.elements.find(e => e.id === element.id)).toMatchObject(element);
  }
});

test('preview layout download requires an unambiguous renderable Modeler preview', async ({ page }) => {
  const xml = await readFile(intake, 'utf8');
  const addRootElement = (element) => xml.replace('</bpmn:definitions>', `${element}</bpmn:definitions>`);
  const button = page.getByRole('button', { name: previewExportLabel, exact: true });
  await page.goto('/');
  await openXml(page, 'semantic', xml);
  await expect(button).toBeVisible();
  for (const mode of ['Viewer', 'Compare']) {
    await page.getByRole('button', { name: mode, exact: true }).click();
    await expect(button).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Modeler', exact: true }).click();
  await expect(button).toBeVisible();

  const vendorMetadata = '<ext:globalConversation xmlns:ext="urn:bpmn-mbt:vendor" xmlns:loc="urn:bpmn-mbt:intake" ext:ref=" loc:Review "><bpmn:globalConversation id="VendorPayload"/></ext:globalConversation>';
  const withVendorMetadata = xml.replace(/(<bpmn:process\b[^>]*>)/, `$1<bpmn:extensionElements>${vendorMetadata}</bpmn:extensionElements>`);
  await openXml(page, 'vendor-metadata', withVendorMetadata);
  await expect(button).toBeVisible();
  const vendorExport = await downloadBpmn(page, previewExportLabel);
  expect(vendorExport.bytes.toString()).toContain(vendorMetadata);

  for (const [name, contents] of [
    ['multiple-processes', addRootElement('<bpmn:process id="Second"><bpmn:task id="Other"/></bpmn:process>')],
    ['collaboration', addRootElement('<bpmn:collaboration id="Collaboration"><bpmn:participant id="Pool" processRef="Intake"/></bpmn:collaboration>')],
    ['global-conversation', addRootElement('<bpmn:globalConversation id="OtherRoot"/>')],
    ['typed-global-conversation', addRootElement(`<bpmn:rootElement xmlns:xsi="${xsiNamespace}" xsi:type="bpmn:tGlobalConversation" id="OtherRoot"/>`)],
    ['duplicate-id', xml.replace('id="Revise"', 'id="Review"')],
    ['empty-process', xml.replace(/<bpmn:process[\s\S]*<\/bpmn:process>/, '<bpmn:process id="Empty"/>')],
    ['authored-diagram', addRootElement('<d:BPMNDiagram xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" id="EmptyDiagram"/>')],
  ]) {
    await openXml(page, name, contents);
    await expect(button).toHaveCount(0);
  }
});

for (const [name, type, namespace] of [
  ['trailing-space', 'bpmn:tGlobalConversation ', ''],
  ['surrounding-xml-space', ' &#x9;alt:tChoreography&#xD;&#xA;', `xmlns:alt="${modelNamespace}"`],
  ['default-namespace', 'tGlobalConversation ', `xmlns="${modelNamespace}"`],
  ['collaboration', ' bpmn:tCollaboration ', ''],
  ['global-choreography-task', ' bpmn:tGlobalChoreographyTask ', ''],
  ['second-process', ' bpmn:tProcess ', ''],
]) {
  test('preview download rejects a padded BPMN root type · ' + name, async ({ page }) => {
    const xml = (await readFile(intake, 'utf8')).replace('</bpmn:definitions>',
      `<bpmn:rootElement ${namespace} xmlns:xsi="${xsiNamespace}" xsi:type="${type}" id="OtherRoot"/></bpmn:definitions>`);
    await page.goto('/');
    await openXml(page, name, xml);
    await expect(page.getByText('7 shapes · 6 connections', { exact: true })).toBeVisible();
    await expectExistingBpmnDownloads(page, name, xml);
    await expect(page.getByRole('button', { name: previewExportLabel, exact: true })).toHaveCount(0);
  });
}

test('preview download resolves typed root QNames in their local XML namespace', async ({ page }) => {
  const xml = (await readFile(intake, 'utf8')).replace('<bpmn:definitions ',
    `<bpmn:definitions xmlns:alt="${modelNamespace}" xmlns:xsi="${xsiNamespace}" `);
  const roots = [
    '<bpmn:rootElement xmlns:alt="urn:vendor" xsi:type=" alt:tGlobalConversation " id="ForeignType"/>',
    '<bpmn:rootElement xsi:type="\u00a0bpmn:tGlobalConversation " id="NonXmlSpace"/>',
  ];
  await page.goto('/');
  await openXml(page, 'local-namespace', xml.replace('</bpmn:definitions>', roots.join('') + '</bpmn:definitions>'));
  await expect(page.getByRole('button', { name: previewExportLabel, exact: true })).toBeVisible();
  const { bytes } = await downloadBpmn(page, previewExportLabel);
  for (const root of roots) expect(bytes.toString()).toContain(root);
});

const wrappedSequenceFlow = '<v:wrapper xmlns:v="urn:vendor"><bpmn:sequenceFlow id="Metadata" sourceRef="Review" targetRef="Decision"/></v:wrapper>';
for (const [name, container, payload] of [
  ['typed-extension', 'extensionElements', `<v:link xmlns:v="urn:vendor" xmlns:xsi="${xsiNamespace}" xsi:type="bpmn:tSequenceFlow" id="Metadata" sourceRef="Review" targetRef="Decision"/>`],
  ['wrapped-extension', 'extensionElements', wrappedSequenceFlow],
  ['wrapped-documentation', 'documentation', wrappedSequenceFlow],
]) {
  test('preview download excludes drawn edges from opaque BPMN payloads · ' + name, async ({ page }) => {
    const xml = (await readFile(intake, 'utf8')).replace(/(<bpmn:process\b[^>]*>)/,
      `$1<bpmn:${container}>${payload}</bpmn:${container}>`);
    await page.goto('/');
    await openXml(page, name, xml);
    await expect(page.getByText('7 shapes · 7 connections', { exact: true })).toBeVisible();
    await expect(page.getByTestId('diagram').locator('.stage-drawing [data-element="Metadata"]')).toHaveCount(1);
    await expectExistingBpmnDownloads(page, name, xml);
    await expect(page.getByRole('button', { name: previewExportLabel, exact: true })).toHaveCount(0);
  });
}

test('compares modeler command, undo and redo results with bpmn-js', async ({page},info) => {
  const xml = await readFile(new URL('./fixtures/intake.bpmn',import.meta.url),'utf8');
  const doc = bpmn.layout({xml});
  await page.goto('/compat.html');
  const external = await page.evaluate(xml => window.editUpstream(xml),doc.xml);
  const editor = bpmn.createEditor(doc);
  const states = [
    editor.apply({type:'create',id:'Added',parent:'Intake',elementType:'Task',x:110,y:360}),
    editor.apply({type:'move',id:'Added',x:150,y:380}),
    editor.apply({type:'reconnect',id:'ToReview',source:'Received',target:'Added'}),
    editor.apply({type:'delete',id:'Added'}),
    editor.undo(),editor.redo(),
  ];
  const routes = [];
  for (const [i,state] of states.entries()) {
    const other = bpmn.parse(external[i]);
    const changes = bpmn.diff(state,other);
    expect(changes.added).toEqual([]);
    expect(changes.removed).toEqual([]);
    expect(changes.semantic).toEqual([]);
    const project = (doc) => {
      const {elements,references} = doc.model;
      return references.filter(r=>elements[r.owner].type_name.startsWith('bpmn:') && r.target !== undefined)
        .map(r=>[elements[r.owner].id,r.property,elements[r.target].id].join('|')).sort();
    };
    expect(project(state)).toEqual(project(other));
    const ours=bpmn.draw(state), theirs=bpmn.draw(other);
    expect(ours.shapes.map(s=>[s.id,s.bounds]).sort()).toEqual(theirs.shapes.map(s=>[s.id,s.bounds]).sort());
    expect(ours.edges.map(e=>e.id).sort()).toEqual(theirs.edges.map(e=>e.id).sort());
    for (const edge of ours.edges) {
      const points = theirs.edges.find(e=>e.id===edge.id).points;
      if (edge.id === 'ToReview' && i >= 2) routes.push({step:i,edge:edge.id,local:edge.points,upstream:points});
      else expect(edge.points).toEqual(points);
    }
  }
  await info.attach('reconnected-waypoints',{body:JSON.stringify(routes),contentType:'application/json'});
  editor.dispose();
});

test('matches the upstream visual data association endpoints before and after reconnect', async ({ page }) => {
  const xml = await readFile(new URL('./fixtures/data-associations.bpmn', import.meta.url), 'utf8');
  const editor = bpmn.createEditor({ xml });
  try {
    const original = editor.state();
    editor.apply({ type: 'reconnect', id: 'Read', source: 'Third', target: 'Other' }, 'Diagram1');
    const edited = editor.apply({ type: 'reconnect', id: 'Write', source: 'Catch', target: 'First' }, 'Diagram2');
    await page.goto('/compat.html');
    await page.waitForFunction(() => typeof window.inspectUpstream === 'function');
    for (const state of [original, edited]) {
      for (const diagram of ['Diagram1', 'Diagram2']) {
        const upstream = await page.evaluate(([xml, diagram]) => window.inspectUpstream(xml, diagram), [state.xml, diagram]);
        for (const id of ['Read', 'Write']) {
          const local = bpmn.draw(state, diagram).edges.find((edge) => edge.id === id);
          expect(upstream.find((edge) => edge.id === id)).toMatchObject({
            source_id: local.source_id, target_id: local.target_id,
          });
        }
      }
    }
    await expect(page.locator('.bjs-powered-by')).toBeVisible();
  } finally {
    editor.dispose();
  }
});

const advancedGraph = (nodes, flows) => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:simulation-oracle"><process id="P">
  ${nodes}${flows.map(([id, source, target]) => `<sequenceFlow id="${id}" sourceRef="${source}" targetRef="${target}"/>`).join('')}
  </process></definitions>`;
const traversed = (state) => state.transitions.flatMap(transition => transition.via ? [transition.via] : []);

async function expectPassiveDataWorkbench(page, name, downloadPath) {
  const bytes = await readFile(new URL('./fixtures/' + name + '.bpmn', import.meta.url));
  const xml = bytes.toString('utf8');
  const path = ['Received', 'Review', 'Approve', 'Done'];
  const flows = ['ToReview', 'ToApprove', 'ToDone'];
  const button = label => page.getByRole('button', { name: label, exact: true });

  await page.goto('/');
  await openXml(page, name, bytes);
  const canvas = page.getByTestId('diagram');
  const dataGeometry = canvas.locator('[data-element="InvoiceRef"], [data-element="ReadInvoice"]');
  await expect(dataGeometry).toHaveCount(2);
  const geometry = await dataGeometry.evaluateAll(groups => groups.map(group => group.innerHTML));
  const before = await downloadBpmn(page, 'BPMN ↓');
  expect(before).toEqual({ name: name + '.bpmn', bytes: Buffer.from(bpmn.parse(xml).xml) });

  await button('Simulate').click();
  await expect(button('Start simulation')).toBeEnabled();
  await button('Start simulation').click();
  const step = button('Step');
  for (const host of path) {
    await expect(canvas.locator('.has-token')).toHaveAttribute('data-element', host);
    await step.click();
  }
  await expect(step).toBeDisabled();
  await expect(canvas.locator('.has-token')).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Token transitions' }).getByRole('listitem')).toHaveText([
    'start Received', 'flow Review', 'flow Approve', 'flow Done', 'end Done',
  ]);
  expect(await dataGeometry.evaluateAll(groups => groups.map(group => group.innerHTML))).toEqual(geometry);
  const after = await downloadBpmn(page, 'BPMN ↓', downloadPath);
  expect(after).toEqual(before);

  const drawing = bpmn.draw(bpmn.parse(after.bytes.toString('utf8')), 'Diagram');
  expect(drawing.shapes.find(shape => shape.id === 'InvoiceRef').bounds).toEqual({ x: 182, y: 30, width: 36, height: 50 });
  const association = drawing.edges.find(edge => edge.id === 'ReadInvoice');
  expect(association.points).toEqual([{ x: 200, y: 80 }, { x: 200, y: 138 }]);
  expect(drawing.edges.filter(edge => flows.includes(edge.id)).map(edge => [edge.id, edge.source_id, edge.target_id])).toEqual(
    flows.map((flow, index) => [flow, path[index], path[index + 1]]),
  );
  return { original: bytes, downloaded: after.bytes, flows };
}

test('invoice data artifacts preserve the Workbench token path, XML and DI', async ({ page }, info) => {
  const { original, downloaded, flows } = await expectPassiveDataWorkbench(page, 'simulator-passive-data');
  expectValidBpmn([original, downloaded], info);
  await page.goto('/compat.html');
  await page.waitForFunction(() => typeof window.runUpstream === 'function');
  const upstream = await page.evaluate(async xml => ({
    model: await window.inspectUpstream(xml, 'Diagram', true),
    trace: await window.runUpstream(xml, { process: 'Payment', start: 'Received' }),
  }), original.toString('utf8'));
  expect(upstream.trace).toEqual(flows);
  expect(upstream.model.warnings).toEqual([]);
  expect(upstream.model.elements).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'InvoiceRef', type: 'bpmn:DataObjectReference', bounds: [182, 30, 36, 50] }),
    expect.objectContaining({ id: 'ReadInvoice', type: 'bpmn:DataInputAssociation', source_id: 'InvoiceRef', target_id: 'Review', points: [[200, 80], [200, 138]] }),
  ]));
  await expect(page.locator('.bjs-powered-by')).toBeVisible();
});

test('invoice with a padded generic data type preserves the Workbench path and download', async ({ page }, info) => {
  // Pinned bpmn-moddle imports the padded invoice as bpmn:FlowElement.
  // The ordinary invoice above serves as the pinned token simulation oracle.
  const name = 'simulator-passive-data-padded';
  const originalPath = fileURLToPath(new URL('./fixtures/' + name + '.bpmn', import.meta.url));
  const downloadPath = info.outputPath(name + '.bpmn');
  const { downloaded } = await expectPassiveDataWorkbench(page, name, downloadPath);
  expect(downloaded.toString('utf8')).toContain('xsi:type=" &#9;b:tDataObject&#10;&#13; "');
  const reopened = name + '-reopened';
  await openXml(page, reopened, downloaded);
  expect(await downloadBpmn(page, 'BPMN ↓')).toEqual({ name: reopened + '.bpmn', bytes: downloaded });

  await test.step('JAXP canary validates padded xsi:type against pinned BPMN20.xsd', async () => {
    // libxml2 can reject the padded prefix before applying QName whitespace collapse.
    const schema = fileURLToPath(import.meta.resolve('bpmn-moddle/resources/bpmn/xsd/BPMN20.xsd'));
    const validator = fileURLToPath(new URL('./fixtures/ValidateBpmn.java', import.meta.url));
    try {
      await promisify(execFile)('java', [validator, schema, originalPath, downloadPath]);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      info.annotations.push({ type: 'XSD validation unavailable', description: 'The padded QName canary requires Java 11 or later.' });
    }
  });
});

for (const { name, artifact, duplicate } of [
  { name: 'invoice-duplicate-data', artifact: '<bpmn:dataObject id="Invoice"/>', duplicate: true },
  { name: 'invoice-anonymous-data', artifact: '<bpmn:dataObject/>', duplicate: false },
]) {
  test(name + ' preflight preserves the Workbench download', async ({ page }) => {
    const original = await readFile(new URL('./fixtures/simulator-passive-data.bpmn', import.meta.url), 'utf8');
    const xml = original.replace('</bpmn:process>', `${artifact}</bpmn:process>`);
    const button = label => page.getByRole('button', { name: label, exact: true });
    await page.goto('/');
    await openXml(page, name, xml);
    const before = await downloadBpmn(page, 'BPMN ↓');
    expect(before).toEqual({ name: name + '.bpmn', bytes: Buffer.from(bpmn.parse(xml).xml) });

    await button('Simulate').click();
    const start = button('Start simulation');
    const diagnostics = page.locator('.diagnostics').getByRole('button').filter({
      has: page.getByText('Simulation requires an unambiguous element ID', { exact: true }),
    });
    const tokens = page.getByTestId('diagram').locator('.has-token');
    if (duplicate) {
      await expect(start).toBeDisabled();
      await expect(diagnostics).toHaveCount(2);
      for (const diagnostic of await diagnostics.all()) {
        await expect(diagnostic).toBeVisible();
        await expect(diagnostic).toHaveClass('error');
        await expect(diagnostic.getByText('Invoice', { exact: true })).toBeVisible();
      }
      await expect(tokens).toHaveCount(0);
    } else {
      await expect(start).toBeEnabled();
      await expect(diagnostics).toHaveCount(0);
      await start.click();
      await expect(tokens).toHaveAttribute('data-element', 'Received');
      await button('Step').click();
      await expect(tokens).toHaveAttribute('data-element', 'Review');
    }
    expect(await downloadBpmn(page, 'BPMN ↓')).toEqual(before);
  });
}

test('inclusive subset and join take the same paths as the pinned token simulator', async ({ page }) => {
  const xml = advancedGraph('<startEvent id="Start"/><inclusiveGateway id="Split"/><task id="A"/><task id="B"/><task id="C"/><inclusiveGateway id="Join"/><endEvent id="End"/>', [
    ['Begin', 'Start', 'Split'], ['ToA', 'Split', 'A'], ['ToB', 'Split', 'B'], ['ToC', 'Split', 'C'],
    ['FromA', 'A', 'Join'], ['FromB', 'B', 'Join'], ['FromC', 'C', 'Join'], ['Finish', 'Join', 'End'],
  ]);
  const doc = bpmn.layout({ xml });
  const sim = bpmn.createSimulator(doc, 'P');
  try {
    sim.step();
    sim.step({ choices: ['ToA', 'ToB'] });
    sim.step();
    sim.step();
    sim.step();
    const state = sim.step();
    expect(state.tokens).toEqual([]);
    await page.goto('/compat.html');
    const upstream = await page.evaluate(([xml, options]) => window.runUpstream(xml, options), [
      doc.xml, { process: 'P', start: 'Start', gateway: 'Split', subset: ['ToA', 'ToB'] },
    ]);
    const local = traversed(state);
    expect(upstream.at(0)).toBe(local.at(0));
    expect(upstream.at(-1)).toBe(local.at(-1));
    expect(upstream.sort()).toEqual(local.sort());
  } finally { sim.dispose(); }
});

for (const interrupting of [true, false]) {
  test('boundary timer routes and surviving hosts match pinned simulation · ' + interrupting, async ({ page }) => {
    const xml = advancedGraph(`<startEvent id="Start"/><parallelGateway id="Fork"/><task id="A"/><task id="B"/>
      <boundaryEvent id="Timer" attachedToRef="A" cancelActivity="${interrupting}"><timerEventDefinition/></boundaryEvent>
      <endEvent id="End"/><endEvent id="Timeout"/>`, [
      ['Begin', 'Start', 'Fork'], ['ToA', 'Fork', 'A'], ['ToB', 'Fork', 'B'],
      ['FinishA', 'A', 'End'], ['FinishB', 'B', 'End'], ['TimedOut', 'Timer', 'Timeout'],
    ]);
    const doc = bpmn.layout({ xml });
    const sim = bpmn.createSimulator(doc, 'P');
    try {
      sim.step(); sim.step();
      const [host] = sim.boundaryTargets();
      const fired = sim.triggerBoundary('Timer', { tokenSerial: host.token_serial });
      const local = sim.step({ serial: fired.tokens.find(token => token.at === 'Timeout').serial });
      await page.goto('/compat.html');
      const upstream = await page.evaluate(([xml, options]) => window.runUpstream(xml, options), [
        doc.xml, { process: 'P', start: 'Start', boundary: 'Timer', host: 'A', wait: ['A', 'B'] },
      ]);
      expect(upstream.traversed).toEqual(traversed(local));
      expect(upstream.hosts).toEqual(local.tokens.map(token => token.at));
    } finally { sim.dispose(); }
  });
}

test('inclusive join excludes a live scope that also reaches a supplied flow', async ({ page }) => {
  const xml = advancedGraph(`<startEvent id="Start"/><parallelGateway id="Fork"/>
    <task id="Choice"/><task id="Ready"/><task id="Missing"/><inclusiveGateway id="Join"/><endEvent id="End"/>`, [
    ['Begin', 'Start', 'Fork'], ['ToChoice', 'Fork', 'Choice'], ['ToReady', 'Fork', 'Ready'],
    ['ViaReady', 'Choice', 'Ready'], ['ToMissing', 'Choice', 'Missing'],
    ['ReadyArrival', 'Ready', 'Join'], ['MissingArrival', 'Missing', 'Join'], ['Finish', 'Join', 'End'],
  ]);
  const doc = bpmn.layout({ xml });
  const sim = bpmn.createSimulator(doc, 'P');
  try {
    sim.step();
    sim.step();
    sim.step({ serial: sim.state().tokens.find(token => token.at === 'Ready').serial });
    expect(sim.state().tokens.map(token => token.at).sort()).toEqual(['Choice', 'Join']);
    const local = sim.step({ serial: sim.state().tokens.find(token => token.at === 'Join').serial });
    await page.goto('/compat.html');
    const upstream = await page.evaluate(([xml, options]) => window.runUpstream(xml, options), [
      doc.xml, { process: 'P', start: 'Start', wait: ['Choice'] },
    ]);
    expect(upstream.hosts).toEqual(['Choice']);
    expect(upstream.traversed.at(-1)).toBe('Finish');
    expect(local.diagnostics).toEqual([]);
    expect(local.tokens.map(token => token.at).sort()).toEqual(['Choice', 'End']);
    expect(upstream.traversed.sort()).toEqual(traversed(local).sort());
  } finally { sim.dispose(); }
});
