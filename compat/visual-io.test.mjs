import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BpmnModdle } from 'bpmn-moddle';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const xml = '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:io"><process id="P"/></definitions>';
const storeXml = xml.replace('<process id="P"/>', '<dataStore id="Other"/><process id="P"/>');

for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test('create, reuse and rebind visual data store references · ' + runtime, async () => {
    const editor = api.createEditor(api.parse(storeXml));
    try {
      const command = {type:'createDataStoreReference',id:'Ref',dataStoreId:'Store',parent:'P',x:30,y:30,name:'Depot'};
      const created = editor.applyBatch([command, {...command,id:'Second',x:120}]);
      const { rootElement, elementsById: byId, warnings } = await new BpmnModdle().fromXML(created.xml);
      assert.deepEqual(warnings, []);
      assert.equal(byId.Ref.$parent, byId.P);
      assert.equal(byId.Ref.name, 'Depot');
      assert.equal(byId.Ref.dataStoreRef, byId.Store);
      assert.equal(byId.Second.dataStoreRef, byId.Store);
      assert.equal(rootElement.rootElements.filter(e => e.$type === 'bpmn:DataStore' && e.id === 'Store').length, 1);
      const shapes = editor.draw().shapes;
      assert.equal(shapes.find(s => s.id === 'Ref')?.kind, 'store');
      assert.equal(shapes.find(s => s.id === 'Second')?.kind, 'store');
      assert.equal(shapes.some(s => s.id === 'Store' || s.id === 'Other'), false);
      const checked = await validateSchema(created);
      assert.equal(checked.valid, true, JSON.stringify(checked.errors));

      const rebound = editor.apply({type:'bindDataStore',id:'Ref',dataStoreId:'Other'});
      const reparsed = await new BpmnModdle().fromXML(rebound.xml);
      assert.deepEqual(reparsed.warnings, []);
      assert.equal(reparsed.elementsById.Ref.dataStoreRef, reparsed.elementsById.Other);
      assert.equal(reparsed.elementsById.Second.dataStoreRef, reparsed.elementsById.Store);
      assert.equal(editor.undo().xml, created.xml);
      assert.equal(editor.redo().xml, rebound.xml);
      for (const dataStoreId of ['Missing', 'P']) {
        assert.throws(() => editor.apply({type:'bindDataStore',id:'Ref',dataStoreId}));
        assert.equal(editor.state().xml, rebound.xml);
      }
    } finally { editor.dispose(); }
  });

  test('create visual process data inputs and outputs with IO sets · ' + runtime, async () => {
    const editor = api.createEditor(api.parse(xml));
    try {
      const initial = editor.state();
      const result = editor.applyBatch([
        {type:'create',elementType:'DataInput',id:'Input',parent:'P',x:30,y:120,name:'Input'},
        {type:'create',elementType:'DataOutput',id:'Output',parent:'P',x:30,y:220,name:'Output'}
      ]);
      const checked = await validateSchema(result);
      assert.equal(checked.valid, true, JSON.stringify(checked.errors));
      const { elementsById: byId, warnings } = await new BpmnModdle().fromXML(result.xml);
      assert.deepEqual(warnings, []);
      const specification = byId.P.ioSpecification;
      assert.equal(specification.$type, 'bpmn:InputOutputSpecification');
      assert.equal(byId.Input.$parent, specification);
      assert.equal(byId.Output.$parent, specification);
      assert.deepEqual(specification.dataInputs, [byId.Input]);
      assert.deepEqual(specification.dataOutputs, [byId.Output]);
      assert.equal(specification.inputSets.length, 1);
      assert.equal(specification.outputSets.length, 1);
      assert.deepEqual(specification.inputSets[0].dataInputRefs, [byId.Input]);
      assert.deepEqual(specification.outputSets[0].dataOutputRefs, [byId.Output]);
      const shapes = editor.draw().shapes;
      assert.equal(shapes.find(s => s.id === 'Input')?.kind, 'data');
      assert.equal(shapes.find(s => s.id === 'Output')?.kind, 'data');
      assert.equal(editor.undo().xml, initial.xml);
      assert.equal(editor.redo().xml, result.xml);
    } finally { editor.dispose(); }
  });
}

for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test('move nested IO, reparent and delete diagram associations · ' + runtime, async () => {
    const editor = api.createEditor(api.parse('<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:io"><process id="P"/></definitions>'));
    const make = (elementType, id, parent, x, y) => ({ type: 'create', elementType, id, parent, x, y });
    try {
      const nested = editor.applyBatch([
        make('SubProcess', 'Sub', 'P', 50, 50),
        make('Task', 'One', 'Sub', 70, 70),
        make('TextAnnotation', 'Note', 'Sub', 180, 70),
        make('DataInput', 'In', 'Sub', 120, 110),
        make('Task', 'Two', 'P', 600, 60),
        { type: 'connect', elementType: 'Association', id: 'Comment', source: 'One', target: 'Note' },
        { type: 'move', id: 'Sub', x: 140, y: 130 }
      ]);
      const bounds = editor.draw().shapes.find(s => s.id === 'In').bounds;
      assert.deepEqual([bounds.x, bounds.y], [210, 190]);
      const moved = editor.apply({ type: 'reconnect', id: 'Comment', source: 'One', target: 'Two' });
      assert.equal((await validateSchema(moved)).valid, true);
      assert.ok(moved.xml.indexOf('id="Comment"') > moved.xml.indexOf('</bpmn:subProcess>'));
      assert.equal(editor.undo().xml, nested.xml);
      assert.equal(editor.redo().xml, moved.xml);
      const deleted = editor.apply({ type: 'delete', id: 'Sub' });
      assert.equal((await validateSchema(deleted)).valid, true);
      assert.doesNotMatch(deleted.xml, /Comment|bpmnElement="In"/);
    } finally { editor.dispose(); }
  });
}

for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test('select an authored IO set by position · ' + runtime, async () => {
    const editor = api.createEditor(api.parse('<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:io"><process id="P"><ioSpecification><inputSet/><inputSet id="Second"/><outputSet/></ioSpecification></process></definitions>'));
    try {
      const command = { type: 'create', elementType: 'DataInput', id: 'Port', parent: 'P', x: 30, y: 60 };
      const initial = editor.state().xml;
      for (const ioSetIndex of [undefined, -1, 0.1, 2]) {
        assert.throws(() => editor.apply({ ...command, ioSetIndex }));
        assert.equal(editor.state().xml, initial);
      }
      const created = editor.apply({ ...command, ioSetIndex: 1 });
      assert.equal((await validateSchema(created)).valid, true);
      assert.match(created.xml, /id="Second"><[^>]*dataInputRefs[^>]*>Port</);
      const deleted = editor.apply({ type: 'delete', id: 'Port' });
      assert.doesNotMatch(deleted.xml, /Port/);
      assert.equal((await validateSchema(deleted)).valid, true);
    } finally { editor.dispose(); }
  });
}

for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test('draw DataObject directly and reuse it across a reference and data association · ' + runtime, async () => {
    const editor = api.createEditor(api.parse('<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:io"><process id="P"/></definitions>'));
    try {
      const data = editor.applyBatch([
        { type: 'create', elementType: 'DataObject', id: 'File', parent: 'P', x: 40, y: 40 },
        { type: 'createDataObjectReference', id: 'Copy', dataObjectId: 'File', parent: 'P', x: 40, y: 200 },
        { type: 'create', elementType: 'Task', id: 'Review', parent: 'P', x: 240, y: 40 },
        { type: 'connect', elementType: 'DataInputAssociation', id: 'Read', source: 'File', target: 'Review' }
      ]);
      assert.equal((await validateSchema(data)).valid, true);
      assert.deepEqual((await new BpmnModdle().fromXML(data.xml)).warnings, []);
      assert.equal(editor.draw().edges.length, 1);
      assert.equal(editor.draw().shapes.length, 3);
      const retained = editor.apply({ type: 'delete', id: 'Copy' });
      assert.match(retained.xml, /bpmnElement="File"/);
      assert.equal(editor.draw().edges.length, 1);
    } finally { editor.dispose(); }
  });
}
