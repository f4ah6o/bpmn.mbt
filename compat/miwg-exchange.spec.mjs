import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { bpmn } from '../dist/bindings/js.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';
import { prepareExchange, prepareModeler, modelerRoundtrip } from './miwg-browser.mjs';

const source = readFileSync(new URL('./miwg-fixture.bpmn', import.meta.url), 'utf8')
  .replace('owner="interoperability"', 'owner="plain" miwg:owner="qualified"')
  .replace('<definitions ', '<definitions xmlns:kind="urn:example:kind" ')
  .replace('locale="en-US"', 'locale="en-US" miwg:kind="kind:Document"');

test.beforeEach(async ({ page }) => {
  await prepareModeler(page);
  await prepareExchange(page);
});

test('opaque extension preservation across a real Modeler edit', async ({ page }) => {
  const temporary = await page.evaluate(xml => {
    window.exchange = window.prepareExchange(xml);
    return { xml: window.exchange.xml, count: window.exchange.protectedCount };
  }, source);
  expect(temporary.count).toBe(1);
  expect(temporary.xml).not.toContain('qualified');
  expect((await validateSchema(temporary)).errors).toEqual([]);
  const result = await modelerRoundtrip(page, temporary.xml, {
    id: 'Task_A', previous: 'Review Alpha', name: 'Revised',
  });
  expect(result.warnings).toEqual([]);
  const restored = await page.evaluate(xml => window.exchange.restore(xml), result.xml);
  expect(restored).not.toContain('urn:f12o:bpmn:exchange:1');
  expect((await validateSchema({ xml: restored })).errors).toEqual([]);
  const doc = bpmn.parse(restored);
  expect(doc.diagramIds).toEqual(['Diagram_A', 'Diagram_B']);
  expect(bpmn.draw(doc).shapes.find(s => s.id === 'Task_A').label).toBe('Revised');
  const metadata = await page.evaluate(xml => {
    const root = new DOMParser().parseFromString(xml, 'application/xml');
    const ns = 'urn:example:miwg:extension';
    const parent = root.getElementsByTagNameNS(ns, 'taskMetadata')[0];
    const child = parent.firstElementChild;
    return [parent.getAttribute('owner'), parent.getAttributeNS(ns, 'owner'),
      child.getAttributeNS(ns, 'kind'), child.lookupNamespaceURI('kind'), child.textContent];
  }, restored);
  expect(metadata).toEqual(['plain', 'qualified', 'kind:Document', 'urn:example:kind', 'Nested extension text for Task_A.']);
});

test('reject ambiguous, lost, changed, foreign and duplicated slots without consuming the session', async ({ page }) => {
  const rejects = await page.evaluate(xml => {
    const prepare = window.prepareExchange;
    const session = prepare(xml);
    const serializer = new XMLSerializer();
    const edit = callback => {
      const dom = new DOMParser().parseFromString(session.xml, 'application/xml');
      const marker = dom.getElementsByTagNameNS('urn:f12o:bpmn:exchange:1', 'preserved')[0];
      callback(marker, dom);
      return serializer.serializeToString(dom);
    };
    const changes = [
      edit(n => n.remove()),
      edit(n => n.after(n.cloneNode(true))),
      edit(n => n.setAttribute('vendor', 'changed')),
      edit((n, d) => d.getElementById('Task_B').prepend(n.parentElement)),
      edit((n, d) => d.getElementById('Task_B').setAttribute('id', 'Task_A')),
      prepare(xml).xml, session.xml.slice(0, -20), '<!DOCTYPE definitions>' + session.xml,
    ];
    const failed = changes.map(text => {
      try { session.restore(text); return false; } catch { return true; }
    });
    session.restore(session.xml);
    return failed;
  }, source);
  expect(rejects).toEqual(Array(8).fill(true));
});

test('reject reordered vendor elements and reserved namespace collisions', async ({ page }) => {
  const errors = await page.evaluate(xml => {
    const session = window.prepareExchange(xml.replace('<miwg:taskMetadata', '<miwg:item/><miwg:taskMetadata'));
    const doc = new DOMParser().parseFromString(session.xml, 'application/xml');
    const [first, second] = doc.getElementsByTagNameNS('urn:f12o:bpmn:exchange:1', 'preserved');
    first.before(second);
    return [
      () => session.restore(new XMLSerializer().serializeToString(doc)),
      () => window.prepareExchange(xml.replace('<definitions ', '<definitions xmlns:other="urn:f12o:bpmn:exchange:1" ')),
    ].map(action => {
      try { action(); return null; } catch (error) { return error.message; }
    });
  }, source);
  expect(errors).toEqual(['Changed extension order', 'Reserved exchange namespace']);
});

test('both editors update activities on all three planes without losing extension attributes or DI', async ({ page }) => {
  const xml = readFileSync(new URL('./miwg-elements.bpmn', import.meta.url), 'utf8');
  expect((await validateSchema({ xml })).errors).toEqual([]);
  const original = bpmn.parse(xml);
  expect(original.diagramIds).toEqual(['Diagram_A', 'Diagram_B', 'Diagram_C']);
  const editor = bpmn.createEditor(original);
  const edits = [];
  try {
    for (const diagramId of original.diagramIds) {
      for (const { id, kind } of bpmn.draw(original, diagramId).shapes) {
        if (kind !== 'activity') continue;
        const previous = 'Lib ' + edits.length;
        editor.applyOnDiagram({ type: 'setName', id, name: previous }, diagramId);
        edits.push({ diagramId, id, previous, name: 'External ' + edits.length });
      }
    }
    expect(edits.length).toBeGreaterThanOrEqual(8);
    const temporary = await page.evaluate(value => {
      window.exchange = window.prepareExchange(value);
      return window.exchange.xml;
    }, bpmn.stringify(editor.state()));
    const result = await modelerRoundtrip(page, temporary, edits);
    expect(result.diagrams).toBe(3);
    expect(result.warnings).toEqual([]);
    const restored = await page.evaluate(value => window.exchange.restore(value), result.xml);
    expect((await validateSchema({ xml: restored })).errors).toEqual([]);
    const returned = bpmn.parse(restored);
    expect(returned.diagramIds).toEqual(original.diagramIds);
    for (const { id, diagramId, name } of edits) {
      editor.applyOnDiagram({ type: 'setName', id, name }, diagramId);
      expect(bpmn.draw(returned, diagramId).shapes.find(shape => shape.id === id).label).toBe(name);
    }
    const diff = bpmn.diffDetailed(editor.state(), returned);
    for (const key of ['added', 'removed', 'semantic', 'geometry']) expect(diff[key]).toEqual([]);
    const metadata = await page.evaluate(values => values.map(value => {
      const dom = new DOMParser().parseFromString(value, 'application/xml');
      return Array.from(dom.getElementsByTagNameNS('*', 'extensionElements'), container =>
        [container.parentNode.id, ...Array.from(container.getElementsByTagName('*'), element =>
          [element.namespaceURI, element.localName, element.textContent.trim(),
            ...Array.from(element.attributes).filter(a => a.namespaceURI !== 'http://www.w3.org/2000/xmlns/')
              .map(a => [a.namespaceURI, a.localName, a.value]).sort()])]);
    }), [xml, restored]);
    expect(metadata[0]).toHaveLength(2);
    expect(metadata[1]).toEqual(metadata[0]);
  } finally {
    editor.dispose();
  }
});

test('anonymous extension owners recover without IDs and cannot become dangling reference targets', async ({ page }) => {
  const result = await page.evaluate(xml => {
    const session = window.prepareExchange(xml.replace('id="Task_A"', ''));
    const doc = new DOMParser().parseFromString(session.xml, 'application/xml');
    const id = doc.getElementsByTagNameNS('*', 'userTask')[0].id;
    doc.getElementById('Task_B').setAttribute('default', id);
    let message;
    try { session.restore(new XMLSerializer().serializeToString(doc)); } catch (error) { message = error.message; }
    return [id.startsWith('Exchange_'), session.restore(session.xml).includes(id), message];
  }, source);
  expect(result).toEqual([true, false, 'Reference to a temporary exchange ID']);
});

const attributes = source
  .replace('id="Task_A"', 'id="Task_A" miwg:name="Private" miwg:kind="kind:Report"')
  .replace('id="Shape_Task_A"', 'id="Shape_Task_A" miwg:color="red"')
  .replace('id="Definitions_MiwgFixture"', 'id="Definitions_MiwgFixture" miwg:version="1"');

test('real Modeler rename protects vendor attributes on definitions, tasks and shapes', async ({ page }) => {
  const temp = await page.evaluate(xml => {
    window.exchange = window.prepareExchange(xml);
    return { xml: window.exchange.xml, count: window.exchange.protectedAttributeCount };
  }, attributes);
  expect(temp.count).toBe(4);
  expect(temp.xml).not.toContain('Private');
  expect((await validateSchema(temp)).errors).toEqual([]);
  const external = await modelerRoundtrip(page, temp.xml, {
    id: 'Task_A', previous: 'Review Alpha', name: 'Approval',
  });
  expect(external.warnings).toEqual([]);
  const restored = await page.evaluate(xml => {
    const result = window.exchange.restore(xml, { expectedRenames: { Task_A: 'Approval' } });
    const doc = new DOMParser().parseFromString(result, 'application/xml');
    const ns = 'urn:example:miwg:extension';
    const task = doc.getElementById('Task_A');
    return { xml: result, values: [task.getAttribute('name'), task.getAttributeNS(ns, 'name'),
      task.getAttributeNS(ns, 'kind'), task.lookupNamespaceURI('kind'),
      doc.documentElement.getAttributeNS(ns, 'version'),
      doc.getElementById('Shape_Task_A').getAttributeNS(ns, 'color')] };
  }, external.xml);
  expect(restored.values).toEqual(['Approval', 'Private', 'kind:Report', 'urn:example:kind', '1', 'red']);
  expect(restored.xml).not.toContain('urn:f12o:bpmn:exchange:1');
  expect((await validateSchema(restored)).errors).toEqual([]);
});

test('reject dropped, duplicated or moved attribute markers, namespace conflicts and competing writes', async ({ page }) => {
  const errors = await page.evaluate(xml => {
    const slot = 'urn:f12o:bpmn:exchange:1';
    const session = window.prepareExchange(xml);
    const mutations = [
      a => a.removeAttributeNS(slot, 'attributes'),
      (a, b) => b.setAttributeNS(slot, 'm:attributes', a.getAttributeNS(slot, 'attributes')),
      (a, b) => { b.setAttributeNS(slot, 'm:attributes', a.getAttributeNS(slot, 'attributes'));
        a.removeAttributeNS(slot, 'attributes'); },
      (a, b) => b.id = a.id,
      a => a.setAttributeNS('urn:example:miwg:extension', 'v:name', 'Overwritten'),
      a => a.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns:kind', 'urn:different'),
    ];
    return mutations.map(mutate => {
      const doc = new DOMParser().parseFromString(session.xml, 'application/xml');
      mutate(doc.getElementById('Task_A'), doc.getElementById('Task_B'));
      try { session.restore(new XMLSerializer().serializeToString(doc)); return null; }
      catch (error) { return error.message; }
    });
  }, attributes);
  expect(errors).toEqual(['An attribute marker was lost', 'Unknown, duplicated or moved attribute marker',
    'Unknown, duplicated or moved attribute marker', 'Missing or ambiguous extension owner: Task_A',
    'Conflicting vendor attribute', 'Conflicting vendor namespace binding']);
});

test('strict rename audit catches unrelated data loss even without vendor data', async ({ page }) => {
  const original = source.replace(/<extensionElements>[\s\S]*?<\/extensionElements>/, '')
    .replace('<incoming>Flow_A_Start_Task', '<documentation>Keep me</documentation><incoming>Flow_A_Start_Task');
  const errors = await page.evaluate(xml => {
    const session = window.prepareExchange(xml);
    const options = { expectedRenames: { Task_B: 'Edited' } };
    const good = xml.replace('name="Check Beta"', 'name="Edited"');
    session.restore(good.replace('Keep me', '<![CDATA[Keep me]]>'), options);
    return [
      xml,
      good.replace('Keep me', ''),
      good.replace('name="Review Alpha"', 'name="Surprise"'),
      good.replace('x="120.25"', 'x="120"'),
      good.replace('targetRef="Task_A"', 'targetRef="Task_B"'),
      good.replace(/<bpmndi:BPMNDiagram[\s\S]*?<\/bpmndi:BPMNDiagram>/, ''),
    ].map(result => {
      try { session.restore(result, options); return null; }
      catch (error) { return error.message; }
    });
  }, original);
  expect(errors).toEqual(Array(6).fill('Unexpected changes outside the requested BPMN renames'));
});

test('a descriptor-free XML editor can rename namespace prefixes and reorder attributes', async ({ page }) => {
  const result = await page.evaluate(xml => {
    const session = window.prepareExchange(xml);
    const edited = session.xml.replaceAll('miwg:', 'vendor:').replaceAll('xmlns:miwg=', 'xmlns:vendor=')
      .replace('id="Task_B" name="Check Beta"', 'name="Edited" id="Task_B"');
    const options = { expectedRenames: { Task_B: 'Edited' } };
    const restored = session.restore(edited, options);
    const dom = new DOMParser().parseFromString(restored, 'application/xml');
    const owner = dom.getElementById('Task_A');
    const opts = window.prepareExchange(xml, { protectVendorAttributes: false });
    return [owner.getAttributeNS('urn:example:miwg:extension', 'name'),
      owner.lookupNamespaceURI('kind'), dom.getElementById('Task_B').getAttribute('name'),
      opts.protectedAttributeCount, opts.protectedCount, opts.xml.includes('Private')];
  }, attributes);
  expect(result).toEqual(['Private', 'urn:example:kind', 'Edited', 0, 1, true]);
});
