import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bpmn as js } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const model = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const namespace = 'urn:example:metadata';
const payload = JSON.stringify({ report: '工程 & <確認>', notes: 'a\nb' });
const target = { id: 'T', namespace, element: 'details' };
const set = { ...target, type: 'setExtensionElement', prefix: 'x', attributes: { value: payload } };
const remove = { ...target, type: 'removeExtensionElement' };
const wrap = (inside = '') =>
  '<definitions xmlns="' + model + '" xmlns:x="urn:unrelated" xmlns:meta="' + namespace + '" targetNamespace="urn:test">' +
  '<process id="P"><task id="T"><documentation>keep</documentation>' + inside +
  '<outgoing>F</outgoing></task><endEvent id="End"/><sequenceFlow id="F" sourceRef="T" targetRef="End"/></process></definitions>';
const extension = (value) => '<extensionElements>' + value + '</extensionElements>';
for (const [name, bpmn] of [['JS', js], ['Wasm GC', wasm]]) {
  test(name + ': insert, undo, redo and remove a namespace-qualified child', () => {
    const editor = bpmn.createEditor({ xml: wrap() });
    try {
      const before = editor.state();
      assert.deepEqual(editor.apply(remove), before);
      const after = editor.apply(set);
      assert.match(after.xml, /<\/documentation><bpmn:extensionElements [^>]*><x2:details xmlns:x2="urn:example:metadata"/);
      assert.match(after.xml, /<\/bpmn:extensionElements><outgoing>/);
      const details = bpmn.parse(after.xml).model.elements.find(e => e.uri === namespace);
      assert.equal(details.attributes.find(a => a.name === 'value').value, payload);
      assert.deepEqual(editor.apply(set), after);
      assert.equal(editor.undo().xml, before.xml);
      assert.deepEqual(editor.redo(), after);
      assert.equal(editor.apply(remove).xml, before.xml);
    } finally { editor.dispose(); }
  });

  test(name + ': patch by URI without dropping other vendors, attributes or nested content', () => {
    const sibling = '<x:details value="unrelated"/><!-- retained -->';
    const child = '<meta:details value="old" other="keep"><x:child/></meta:details>';
    const editor = bpmn.createEditor({ xml: wrap(extension(sibling + child)) });
    try {
      const before = editor.state();
      const patch = editor.apply({ ...set, attributes: { value: 'updated' } });
      assert.equal(patch.xml, before.xml.replace('value="old"', 'value="updated"'));
      assert.equal(editor.apply(remove).xml, bpmn.parse(wrap(extension(sibling))).xml);
      assert.equal(editor.undo().xml, patch.xml);
      assert.equal(editor.undo().xml, before.xml);
    } finally { editor.dispose(); }
  });

  test(name + ': reject unsafe names, ambiguous matches and malformed attributes atomically', () => {
    const editor = bpmn.createEditor({ xml: wrap(extension('<meta:details/><meta:details/>')) });
    try {
      const before = editor.state();
      for (const cmd of [set, remove]) {
        assert.throws(() => editor.apply(cmd), e => e.diagnostic?.code === 'ambiguous-extension');
      }
      for (const invalid of [{ namespace: model }, { namespace: '' }, { prefix: 'xml' },
        { element: 'x:child' }, { attributes: { xmlns: 'urn:x' } }, { attributes: { value: 42 } },
        { attributes: { 'bad name': 'no' } }]) {
        assert.throws(() => editor.apply({ ...set, element: 'other', ...invalid }),
          e => e.diagnostic?.code === 'invalid-extension');
      }
      assert.deepEqual(editor.state(), before);
    } finally { editor.dispose(); }
  });
}
