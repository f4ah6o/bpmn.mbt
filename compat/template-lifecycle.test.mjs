import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const fixture = (name) => readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');
const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const original = fixture('extensions.bpmn');
const uuidPattern = /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/g;
const code = (name) => (error) => error.diagnostic?.code === name;

// Same supported UUID binding families as the pinned GeneratedValueBehavior fixture.
const generated = {
  id: 'generated-examples', name: 'Generated examples', version: 1, appliesTo: ['bpmn:Task'],
  properties: [
    { type: 'property', name: 'name' },
    { type: 'zeebe:input', name: 'generated-input' },
    { type: 'zeebe:output', source: 'generated-output' },
    { type: 'zeebe:property', name: 'generated-property' },
    { type: 'zeebe:taskDefinition:type' },
    { type: 'zeebe:taskHeader', key: 'generated-header' },
  ].map((binding, index) => ({ ...(index < 2 ? { type: 'Hidden' } : {}), generatedValue: { type: 'uuid' }, binding })),
};

const fields = {
  id: 'conditional', version: 1, name: 'Conditional', appliesTo: ['bpmn:ServiceTask'],
  properties: [
    { id: 'enabled', label: 'Enabled', type: 'Boolean', value: false, binding: { type: 'zeebe:property', name: 'enabled' } },
    { id: 'child', label: 'Dependent', type: 'String', value: 'initial', condition: { property: 'enabled', equals: true }, binding: { type: 'zeebe:taskHeader', key: 'dependent' } },
    { id: 'typed', type: 'Hidden', value: 'no', condition: { property: 'enabled', equals: 'true' }, binding: { type: 'zeebe:taskHeader', key: 'typed' } },
    { id: 'number', type: 'Number', value: 5, binding: { type: 'zeebe:property', name: 'number' } },
    { type: 'Hidden', value: 'correct', condition: { property: 'number', equals: 5 }, binding: { type: 'zeebe:taskHeader', key: 'numeric' } },
    { type: 'Hidden', value: 'wrong', condition: { property: 'number', equals: '5' }, binding: { type: 'zeebe:taskHeader', key: 'wrong-numeric' } },
  ],
};

for (const [name, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('UUIDs are committed across apply, reapply, versions, history and reopen · ' + name, () => {
    const editor = api.createEditor({ xml: original });
    try {
      assert.deepEqual(api.validateTemplate(generated), []);
      const command = { type: 'applyTemplate', id: 'Work', template: generated };
      const first = editor.apply(command);
      const ids = first.xml.match(uuidPattern);
      assert.equal(new Set(ids).size, 6);
      assert(ids.every((id) => id[14] === '4'));
      assert.equal(editor.apply(command).xml, first.xml);
      const updated = { ...generated, version: 2, properties: [...generated.properties,
        { type: 'Hidden', generatedValue: { type: 'uuid' }, binding: { type: 'zeebe:taskHeader', key: 'new-version-header' } }] };
      assert.throws(() => editor.apply({ ...command, template: updated }), code('previous-template-required'));
      assert.deepEqual(editor.state().xml, first.xml);
      const second = editor.apply({ ...command, template: updated, previous: generated });
      const nextIds = second.xml.match(uuidPattern);
      assert.equal(new Set(nextIds).size, 7);
      assert(ids.every((id) => nextIds.includes(id)));
      assert.equal(editor.undo().xml, first.xml);
      assert.equal(editor.redo().xml, second.xml);
      const reopened = api.createEditor(second);
      try {
        assert.equal(reopened.apply({ ...command, template: updated }).xml, second.xml);
      } finally { reopened.dispose(); }
    } finally { editor.dispose(); }
  });

  test('conditional field changes are typed and unlink differs from removal · ' + name, () => {
    const editor = api.createEditor({ xml: original });
    try {
      const first = editor.apply({ type: 'applyTemplate', id: 'Work', template: fields });
      assert(!first.xml.includes('key="dependent"'));
      assert(first.xml.includes('key="numeric"'));
      assert(!first.xml.includes('key="wrong-numeric"'));
      assert.deepEqual(editor.templateFields('Work', fields).map((field) => field.id), ['enabled', 'number']);
      const change = { type: 'setTemplateField', id: 'Work', template: fields, fieldId: 'enabled', value: true };
      const enabled = editor.apply(change);
      assert(enabled.xml.includes('key="dependent" value="initial"'));
      assert(!enabled.xml.includes('key="typed"'));
      const edited = editor.apply({ ...change, fieldId: 'child', value: 'edited' });
      assert(edited.xml.includes('key="dependent" value="edited"'));
      const disabled = editor.apply({ ...change, value: false });
      assert(!disabled.xml.includes('key="dependent"'));
      assert.equal(editor.undo().xml, edited.xml);
      assert.equal(editor.redo().xml, disabled.xml);
      assert.equal(editor.undo().xml, edited.xml);
      const checkpoint = editor.state();
      assert.throws(() => editor.apply({ ...change, value: 'true' }), code('invalid-template-field'));
      assert.throws(() => editor.apply({ type: 'removeTemplate', id: 'Work', template: { ...fields, version: 2 } }), code('template-mismatch'));
      assert.deepEqual(editor.state(), checkpoint);
      const unlinked = editor.apply({ type: 'unlinkTemplate', id: 'Work' });
      assert(unlinked.xml.includes('key="dependent" value="edited"'));
      assert(!unlinked.xml.includes('modelerTemplate='));
      assert.equal(editor.undo().xml, edited.xml);
      const removed = editor.apply({ type: 'removeTemplate', id: 'Work', template: fields });
      assert(!removed.xml.includes('key="dependent"'));
      assert(!removed.xml.includes('name="enabled"'));
      assert(!removed.xml.includes('modelerTemplate='));
      assert(removed.xml.includes('custom:blob'));
      assert.equal(editor.undo().xml, edited.xml);
      assert.equal(editor.redo().xml, removed.xml);
    } finally { editor.dispose(); }
  });
}

test('validates missing conditions and a cycle before editing any fields', () => {
  for (const [name, mutate] of [
    ['Unknown template condition', (template) => { template.properties[1].condition.property = 'missing'; }],
    ['contain a cycle', (template) => { template.properties[0].condition = { property: 'child', equals: 'initial' }; }],
  ]) {
    const broken = structuredClone(fields);
    mutate(broken);
    assert(bpmn.validateTemplate(broken).some((issue) => issue.message.includes(name)));
    const editor = bpmn.createEditor({ xml: original });
    try {
      const before = editor.state();
      assert.throws(() => editor.apply({ type: 'applyTemplate', id: 'Work', template: broken }), code('invalid-template'));
      assert.deepEqual(editor.state(), before);
    } finally { editor.dispose(); }
  }
});

for (const api of [bpmn, wasm]) {
  test(`template morphs enforce standalone task compatibility · ${api === bpmn ? 'JS' : 'Wasm GC'}`, () => {
    const doc = (task) => ({
      xml: `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
        xmlns:m="http://www.omg.org/spec/BPMN/20100524/MODEL"
        xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:v="urn:vendor">
        <process id="P">${task}</process></definitions>`,
    });
    const template = {
      id: 'morph-review', name: 'Convert task', version: 1, appliesTo: ['bpmn:Task'],
      elementType: { value: 'bpmn:UserTask' }, properties: [],
    };
    for (const task of [
      '<scriptTask id="T" scriptFormat="text/plain"/>',
      '<scriptTask id="T"><script>example</script></scriptTask>',
      '<task id="T" xsi:type="m:tScriptTask"/>',
    ]) {
      const editor = api.createEditor(doc(task));
      try {
        const one = editor.apply({ type: 'setName', id: 'T', name: 'Prior edit' });
        const two = editor.apply({ type: 'setName', id: 'T', name: 'Redo candidate' });
        assert.equal(editor.undo().xml, one.xml);
        const checkpoint = editor.state();
        for (const action of [
          { type: 'applyTemplate', id: 'T', template },
          { type: 'replaceTask', id: 'T', elementType: 'UserTask' },
        ]) {
          assert.throws(() => editor.apply(action), code('incompatible-task-data'));
          assert.deepEqual(editor.state(), checkpoint);
        }
        assert.equal(editor.redo().xml, two.xml);
        assert.equal(editor.undo().xml, one.xml);
      } finally { editor.dispose(); }
    }

    const editor = api.createEditor(doc('<task id="T" name="Keep" v:authored="yes"><documentation>Preserve</documentation></task>'));
    try {
      const before = editor.state();
      const after = editor.apply({ type: 'applyTemplate', id: 'T', template });
      assert.match(after.xml, /<userTask\b[^>]* id="T" name="Keep" v:authored="yes"/);
      assert.match(after.xml, /<documentation>Preserve<\/documentation>/);
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.redo().xml, after.xml);
    } finally { editor.dispose(); }
  });
}
