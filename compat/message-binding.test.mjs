import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bpmn as js } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));

const xml = readFileSync(new URL('./fixtures/message-binding.bpmn', import.meta.url), 'utf8');
const id = 'WaitForNotification';
const existing = (id) => ({ kind: 'existing', id });
const create = (name) => ({ kind: 'create', name });
const bind = (binding, eventId = id) => ({ type: 'bindMessage', id: eventId, binding });
const value = (entry, key) => entry.attributes.find(attr => attr.name === key && attr.uri === '')?.value;
const di = (xml) => xml.slice(xml.indexOf('<bpmndi:BPMNDiagram'));

for (const [backend, bpmn] of [['JS', js], ['Wasm', wasm]]) {
  test(backend + ': create or reuse a named message with one undo and stable graph and DI', () => {
    const original = bpmn.parse(xml);
    for (const [binding, messageId, name] of [
      [existing('Notification'), 'Notification', 'Existing notification'],
      [create('  Review & approve  '), 'Message', 'Review & approve'],
    ]) {
      const editor = bpmn.createEditor(original);
      try {
        const before = editor.state();
        assert.deepEqual(editor.messageBindingOptions(id), [{ id: 'Notification', name: 'Existing notification' }]);
        const after = editor.applyOnDiagram(bind(binding), 'NotificationDiagram');
        assert.equal(after.canUndo, true);
        assert.equal(editor.messageBindingOptions(id), null);
        assert.equal(di(after.xml), di(before.xml));

        const reloaded = bpmn.parse(after.xml);
        const { elements, references } = reloaded.model;
        const catchIndex = elements.findIndex(entry => entry.id === id);
        const defs = elements.filter(entry => entry.parent === catchIndex);
        assert.deepEqual(defs.map(entry => entry.type_name), ['bpmn:MessageEventDefinition']);
        const ref = references.find(ref => ref.owner === elements.indexOf(defs[0]) && ref.property === 'messageRef');
        assert.equal(ref.text, messageId);
        const message = elements[ref.target];
        assert.equal(message.id, messageId);
        assert.equal(message.type_name, 'bpmn:Message');
        assert.equal(message.parent, 0);
        assert.equal(value(message, 'name'), name);
        assert.equal(elements.filter(entry => entry.type_name === 'bpmn:Message').length, binding.kind === 'create' ? 2 : 1);

        for (const entry of before.model.elements.filter(entry => entry.id)) {
          const retained = elements.find(candidate => candidate.id === entry.id);
          assert.deepEqual(retained.attributes, entry.attributes, entry.id);
        }
        const diagram = bpmn.drawDetailed(reloaded).drawing;
        assert.equal(diagram.shapes.find(shape => shape.id === id).symbol, 'MessageEventDefinition');
        assert.deepEqual(diagram.edges, bpmn.drawDetailed(before).drawing.edges);

        const undone = editor.undo();
        assert.equal(undone.xml, before.xml);
        assert.equal(undone.canUndo, false);
        assert.equal(undone.canRedo, true);
        assert.equal(editor.redo().xml, after.xml);
      } finally {
        editor.dispose();
      }
    }
  });

  test(backend + ': invalid message bindings preserve XML and both history stacks', () => {
    const withDefinition = (definition) => xml.replace(
      'name="Wait for notification"/>',
      'name="Wait for notification">' + definition + '</bpmn:intermediateCatchEvent>',
    );
    const cases = [
      [xml, bind(create('New'), 'Received'), 'nonblank-message-catch'],
      [xml, bind(existing('Missing')), 'invalid-message-id'],
      [xml, bind(existing('external:Notification')), 'invalid-message-id'],
      [xml, bind(existing('local:Notification')), 'invalid-message-id'],
      [xml, bind(existing('ReviewNotification')), 'invalid-message-id'],
      [xml.replace('name="Existing notification"', 'name=" "'), bind(existing('Notification')), 'invalid-message-id'],
      [xml.replace('id="Done"', 'id="Notification"'), bind(existing('Notification')), 'duplicate-id'],
      [xml, bind(create('   ')), 'invalid-message-name'],
      [xml, bind(create('bad\u0000name')), 'invalid-xml-output'],
      [xml, bind({ kind: 'create', id: 'Notification', name: 'New' }), 'invalid-message-binding'],
      [xml, bind({ kind: 'existing', id: 'Notification', name: null }), 'invalid-message-binding'],
      ...[
        '<bpmn:messageEventDefinition messageRef="Notification"/>',
        '<bpmn:messageEventDefinition messageRef="Missing"/>',
        '<bpmn:messageEventDefinition messageRef="external:Notification"/>',
        '<bpmn:timerEventDefinition/>',
        '<bpmn:signalEventDefinition/>',
        '<bpmn:messageEventDefinition messageRef="Notification"/><bpmn:timerEventDefinition/>',
        '<bpmn:eventDefinitionRef>Missing</bpmn:eventDefinitionRef>',
        '<bpmn:eventDefinitionRef/>',
      ].map(definition => [withDefinition(definition), bind(create('New')), 'nonblank-message-catch']),
    ];
    for (const [source, command, code] of cases) {
      const editor = bpmn.createEditor(bpmn.parse(source));
      try {
        editor.apply({ type: 'setName', id: 'Received', name: 'First edit' });
        const redo = editor.apply({ type: 'setName', id: 'Received', name: 'Second edit' });
        assert.throws(() => editor.apply(command), error => error.diagnostic?.code === code);
        assert.deepEqual(editor.state(), redo);
        const before = editor.undo();
        assert.throws(() => editor.apply(command), error => error.diagnostic?.code === code);
        assert.deepEqual(editor.state(), before);
        assert.equal(editor.redo().xml, redo.xml);
      } finally {
        editor.dispose();
      }
    }
  });

  test(backend + ': allocating a message ID leaves unrelated dangling references unresolved', () => {
    const source = xml.replace('<bpmn:startEvent id="Received"/>',
      '<bpmn:startEvent id="Received"><bpmn:messageEventDefinition messageRef="local:Message"/></bpmn:startEvent>');
    const editor = bpmn.createEditor(bpmn.parse(source));
    try {
      const { model } = bpmn.parse(editor.apply(bind(create('New'))).xml);
      const refs = model.references.filter(ref => ref.property === 'messageRef');
      assert.deepEqual(refs.map(ref => ref.text), ['local:Message', 'Message_2']);
      assert.equal(refs[0].target, undefined);
      assert.equal(model.elements[refs[1].target].id, 'Message_2');
    } finally {
      editor.dispose();
    }
  });
}
