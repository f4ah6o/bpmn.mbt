import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BpmnModdle } from 'bpmn-moddle';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const xml = '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:io"><process id="P"/></definitions>';
const make = (elementType, id, x) => ({ type: 'create', elementType, id, parent: 'P', x, y: 80 });
const connect = (elementType, id, source, target) => ({ type:'connect', id, source, target, elementType });
for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test('create, route and undo activity/event data associations · ' + runtime, async () => {
    const editor = api.createEditor(api.parse(xml));
    try {
      const initial = editor.applyBatch([
        make('UserTask','Work',300), make('StartEvent','Start',50), make('EndEvent','End',600),
        { type:'createDataObjectReference', parent:'P', dataObjectId:'File', id:'Doc', x:300, y:300 }
      ]);
      const result = editor.applyBatch([
        connect('DataOutputAssociation','Write','Work','Doc'),
        connect('DataInputAssociation','Read','Doc','Work'),
        connect('DataInputAssociation','Finish','Doc','End'),
        connect('DataOutputAssociation','Begin','Start','Doc')
      ]);
      const checked = await validateSchema(result);
      assert.equal(checked.valid, true, JSON.stringify(checked.errors));
      assert.deepEqual((await new BpmnModdle().fromXML(result.xml)).warnings, []);
      assert.equal(api.draw(result).edges.length, 4);
      assert.equal(editor.undo().xml, initial.xml);
      assert.equal(editor.redo().xml, result.xml);
      assert.throws(() => editor.apply(connect('DataInputAssociation','Bad','Doc','Start')));
      assert.equal(editor.state().xml, result.xml);
      editor.apply({type:'delete', id:'Write'});
      assert.equal(editor.draw().edges.length, 3);
    } finally { editor.dispose(); }
  });
}

for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test('white-box pool and Process commit together · ' + runtime, async () => {
    const editor = api.createEditor(api.parse(xml.replace('<process id="P"/>', '<collaboration id="C"/>')));
    try {
      const pool = {type:'createPool', id:'Pool', processId:'P', parent:'C', name:'Review', x:50, y:30};
      const initial = editor.state();
      assert.throws(() => editor.apply({...pool,processId:'C'}));
      const state = editor.apply(pool);
      assert.equal(editor.draw().shapes[0].pool_with_process, true);
      assert.equal(editor.undo().xml, initial.xml);
      assert.equal(editor.redo().xml, state.xml);
      const result = editor.apply(make('UserTask','Work',120));
      const checked = await validateSchema(result);
      assert.equal(checked.valid, true, JSON.stringify(checked.errors));
      assert.deepEqual((await new BpmnModdle().fromXML(result.xml)).warnings, []);
    } finally { editor.dispose(); }
  });
}
