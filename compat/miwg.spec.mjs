import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { bpmn } from '../dist/bindings/js.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';
import { prepareModeler, modelerRoundtrip } from './miwg-browser.mjs';

const source = readFileSync(new URL('./miwg-fixture.bpmn', import.meta.url), 'utf8');

function geometry(doc) {
  return doc.diagramIds.map(id => {
    const { shapes, edges } = bpmn.draw(doc, id);
    return {
      shapes: shapes.map(({ id, bounds }) => [id, bounds]),
      edges: edges.map(({ id, points }) => [id, points]),
    };
  });
}

test('two-way Modeler editing keeps foreign extensions and fractional DI on both diagrams', async ({ page }) => {
  await prepareModeler(page);
  const original = bpmn.parse(source);
  expect(original.diagramIds).toHaveLength(2);
  expect((await validateSchema({ xml: source })).errors).toEqual([]);
  const editor = bpmn.createEditor(original);
  try {
    const edited = editor.apply({ type: 'setName', id: 'Task_A', name: 'Library edit' });
    const result = await modelerRoundtrip(page, bpmn.stringify(edited), {
      id: 'Task_A', previous: 'Library edit', name: 'Modeler edit',
    });
    expect(result.warnings).toEqual([]);
    const returned = bpmn.parse(result.xml);
    expect(returned.diagramIds).toEqual(original.diagramIds);
    expect(geometry(returned)).toEqual(geometry(original));
    const expected = editor.apply({ type: 'setName', id: 'Task_A', name: 'Modeler edit' });
    expect(bpmn.diffDetailed(expected, returned).semantic).toEqual([]);
    expect((await validateSchema({ xml: result.xml })).errors).toEqual([]);
    const extensions = await page.evaluate(([before, after]) => {
      return [before, after].map(xml => {
        const root = new DOMParser().parseFromString(xml, 'application/xml');
        const task = root.getElementById('Task_A');
        const extension = task.getElementsByTagNameNS('*', 'extensionElements')[0];
        return Array.from(extension.getElementsByTagNameNS('*', '*'), node => [
          node.namespaceURI, node.localName, node.textContent.trim(),
          Array.from(node.attributes).filter(a => a.prefix !== 'xmlns')
            .map(a => [a.namespaceURI, a.localName, a.value]).sort(),
        ]);
      });
    }, [source, bpmn.stringify(returned)]);
    expect(extensions[0].length).toBeGreaterThan(1);
    expect(extensions[1]).toEqual(extensions[0]);
  } finally {
    editor.dispose();
  }
});

test('library preserves qualified foreign attributes even where plain Modeler strips their prefix', async ({ page }) => {
  await prepareModeler(page);
  const qualified = source.replace('owner="interoperability"', 'miwg:owner="interoperability"');
  const xml = bpmn.stringify(bpmn.parse(qualified));
  const direct = await modelerRoundtrip(page, qualified);
  const roundTrip = await modelerRoundtrip(page, xml);
  const owners = await page.evaluate(inputs => inputs.map(input => {
    const root = new DOMParser().parseFromString(input, 'application/xml');
    const node = root.getElementsByTagNameNS('urn:example:miwg:extension', 'taskMetadata')[0];
    return [node.getAttributeNS(node.namespaceURI, 'owner'), node.getAttribute('owner')];
  }), [xml, direct.xml, roundTrip.xml]);
  expect(owners[0]).toEqual(['interoperability', null]);
  expect(owners[1]).toContain('interoperability');
  expect(owners[2]).toEqual(owners[1]);
});
