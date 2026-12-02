import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { BpmnModdle } from 'bpmn-moddle';
import { localProjection, upstreamProjection } from './projection.mjs';

async function replay(nodes, edits) {
  const tasks = nodes.map(({ value, prefix }, i) => {
    const incoming = i ? `<incoming xmlns:${prefix}="urn:local">${prefix}:F${i}</incoming>` : '';
    return `<task id="T${i}" name="N${value}&amp;">${incoming}</task>`;
  });
  const flows = nodes.slice(1).map(({ value }, offset) => {
    const i = offset + 1;
    return `<sequenceFlow id="F${i}" sourceRef="T${value % i}" targetRef="T${i}"/>`;
  });
  const xml =
    '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:q="urn:foreign" targetNamespace="urn:local"><process id="P">' +
    tasks.join('') +
    flows.join('') +
    '</process></definitions>';
  const doc = bpmn.parse(xml);
  const editor = bpmn.createEditor(doc, { historyLimit: edits.length });
  try {
    const ids = nodes.map((_, i) => 'T' + i);
    for (const [i, index] of edits.entries()) {
      const target = index % nodes.length;
      if (index % 3 === 0) {
        editor.apply({ type: 'setName', id: ids[target], name: 'Changed ' + i });
        continue;
      }
      const replacement = 'Edited' + i;
      editor.apply({ type: 'renameId', id: ids[target], newId: replacement });
      ids[target] = replacement;
    }
    const edited = editor.state();
    assert.deepEqual(edited.diagnostics, []);
    const projection = localProjection(edited);
    for (let i = 1; i < nodes.length; i++) assert(projection.references.includes(ids[i] + '|incoming|F' + i));
    // bpmn-moddle resolves these IDREFs only in unqualified form.
    const unqualified = edited.xml.replace(/>(?:q|r):F/g, '>F');
    assert.deepEqual(
      projection,
      upstreamProjection((await new BpmnModdle().fromXML(unqualified)).rootElement),
    );
    for (let i = 0; i < edits.length; i++) editor.undo();
    assert.deepEqual(localProjection(editor.state()), localProjection(doc));
    for (let i = 0; i < edits.length; i++) editor.redo();
    assert.equal(editor.state().xml, edited.xml);
  } finally {
    editor.dispose();
  }
}

for (const seed of [42, 1024, 82943, 205692])
  test('generated XML, QName, graph and edit replay · ' + seed, async () => {
    let state = seed;
    const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0);
    const nodes = Array.from({ length: 2 + (next() % 12) }, () => ({
      value: next(),
      prefix: next() % 3 === 0 ? 'r' : 'q',
    }));
    const edits = Array.from({ length: 3 + (next() % 12) }, next);
    try {
      await replay(nodes, edits);
    } catch (cause) {
      for (const list of [nodes, edits]) {
        for (let i = list.length - 1; i >= 0; i--) {
          if (list === nodes && list.length === 1) break;
          const [item] = list.splice(i, 1);
          try {
            await replay(nodes, edits);
            list.splice(i, 0, item);
          } catch {}
        }
      }
      throw new Error(JSON.stringify({ seed, nodes, edits }), { cause });
    }
  });
