import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BpmnModdle } from 'bpmn-moddle';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const model = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const di = 'http://www.omg.org/spec/BPMN/20100524/DI';
const xml = `<x:definitions xmlns:x="${model}" xmlns:z="${di}" targetNamespace="urn:model-commands"><x:process id="P"><x:task id="T" name="Original"><x:outgoing>F</x:outgoing></x:task><x:endEvent id="End"><x:incoming>F</x:incoming></x:endEvent><x:sequenceFlow id="F" sourceRef="T" targetRef="End"/></x:process><z:BPMNDiagram id="Diagram"><z:BPMNPlane id="Plane" bpmnElement="P"/></z:BPMNDiagram></x:definitions>`;
const create = (parent, element) => parent === undefined
  ? { type: 'createModelElement', element }
  : { type: 'createModelElement', parent, element };
const ordered = (xml, ids) => {
  const positions = ids.map(id => xml.indexOf('id="' + id + '"'));
  assert(positions.every(position => position >= 0), xml);
  assert(positions.every((position, index) => index === 0 || positions[index - 1] < position), xml);
};
const check = async (state) => {
  const checked = await validateSchema(state);
  assert.equal(checked.valid, true, JSON.stringify(checked.errors));
  return new BpmnModdle().fromXML(state.xml);
};

for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test('create root message and signal before existing DI · ' + runtime, async () => {
    const editor = api.createEditor(api.parse(xml));
    try {
      const initial = editor.state();
      const withMessage = editor.apply(create(undefined, { tag: 'message', attributes: { id: 'Message', name: 'Order' } }));
      const withSignal = editor.apply(create(undefined, { tag: 'signal', attributes: { id: 'Signal', name: 'Alarm' } }));
      ordered(withSignal.xml, ['Message', 'Signal', 'Diagram']);
      const { elementsById, warnings } = await check(withSignal);
      assert.deepEqual(warnings, []);
      assert.equal(elementsById.Message.$type, 'bpmn:Message');
      assert.equal(elementsById.Signal.$type, 'bpmn:Signal');
      assert.equal(editor.undo().xml, withMessage.xml);
      assert.equal(editor.redo().xml, withSignal.xml);
      assert.equal(editor.undo().xml, withMessage.xml);
      assert.equal(editor.undo().xml, initial.xml);
    } finally { editor.dispose(); }
  });

  test('insert ordered activity declarations and update attributes · ' + runtime, async () => {
    const editor = api.createEditor(api.parse(xml));
    try {
      editor.apply(create('T', { tag: 'property', attributes: { id: 'Prop', name: 'State' } }));
      editor.apply(create('T', {
        tag: 'ioSpecification',
        attributes: { id: 'IO' },
        children: [
          { tag: 'dataInput', attributes: { id: 'Input', name: 'Input payload', isCollection: 'false' } },
          { tag: 'inputSet', attributes: { id: 'Inputs' }, children: [{ tag: 'dataInputRefs', text: 'Input' }] },
          { tag: 'outputSet', attributes: { id: 'Outputs' } },
        ],
      }));
      const created = editor.apply(create('T', {
        tag: 'standardLoopCharacteristics',
        attributes: { id: 'Loop', testBefore: 'true', loopMaximum: '3' },
      }));
      ordered(created.xml, ['IO', 'Prop', 'Loop', 'F']);
      const { elementsById: e, warnings } = await check(created);
      assert.deepEqual(warnings, []);
      assert.deepEqual(e.T.properties, [e.Prop]);
      assert.equal(e.T.ioSpecification, e.IO);
      assert.deepEqual(e.IO.dataInputs, [e.Input]);
      assert.deepEqual(e.IO.inputSets, [e.Inputs]);
      assert.deepEqual(e.IO.outputSets, [e.Outputs]);
      assert.deepEqual(e.Inputs.dataInputRefs, [e.Input]);
      assert.equal(e.T.loopCharacteristics, e.Loop);
      const renamed = editor.apply({ type: 'updateModelElement', id: 'Input', attributes: { name: 'Renamed input', isCollection: null } });
      const input = renamed.model.elements.find(element => element.id === 'Input');
      const attribute = name => input.attributes.find(attribute => attribute.name === name)?.value;
      assert.equal(attribute('name'), 'Renamed input');
      assert.equal(attribute('isCollection'), undefined);
      assert.equal(editor.undo().xml, created.xml);
      assert.equal(editor.redo().xml, renamed.xml);
    } finally { editor.dispose(); }
  });

  test('reject invalid model commands without changing the original · ' + runtime, () => {
    const editor = api.createEditor(api.parse(xml));
    try {
      const original = editor.state();
      for (const command of [
        create('T', { tag: 'notARealElement', attributes: { id: 'Unknown' } }),
        create('T', { tag: 'property', attributes: { id: 'UnknownAttr', madeUp: 'x' } }),
        create(undefined, { tag: 'signal', attributes: { id: 'T' } }),
        create('T', { tag: 'inputSet', attributes: { id: 'Misplaced' } }),
        create('P', { tag: 'sequenceFlow', attributes: { id: 'BrokenFlow' } }),
        create('T', { tag: 'standardLoopCharacteristics', attributes: { id: 'BadLoop', testBefore: 'perhaps' } }),
      ]) {
        assert.throws(() => editor.apply(command));
        assert.deepEqual(editor.state(), original);
      }
      const loop = { tag: 'standardLoopCharacteristics', attributes: { id: 'Loop', testBefore: 'false' } };
      const withLoop = editor.apply(create('T', loop));
      for (const command of [
        create('T', { tag: 'standardLoopCharacteristics', attributes: { id: 'SecondLoop' } }),
        { type: 'updateModelElement', id: 'T', attributes: { name: 42 } },
      ]) {
        assert.throws(() => editor.apply(command));
        assert.deepEqual(editor.state(), withLoop);
      }
    } finally { editor.dispose(); }
  });
}

for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test('anonymous reference edits and failed batch preserve metadata · ' + runtime, async () => {
    const foreign = '<x:extensionElements><v:foreign xmlns:v="urn:v"><x:task id="Shadow"/></v:foreign></x:extensionElements>';
    const editor = api.createEditor(api.parse(xml.replace('<x:outgoing>', foreign + '<x:outgoing>')));
    try {
      const add = create('T', { tag: 'documentation', text: 'first' });
      editor.applyBatch([add, add]);
      const state = editor.apply({
        type: 'updateModelElement', id: 'T', path: [{ tag: 'documentation', index: 1 }], text: 'second < &',
      });
      assert.match(state.xml, /first[\s\S]*second &lt; &amp;/);
      assert.match(state.xml, /urn:v/);
      assert.equal((await validateSchema(state)).valid, true);
      for (const bad of [
        { type: 'updateModelElement', id: 'T', path: [{ tag: 'outgoing' }], text: 'Missing' },
        { type: 'updateModelElement', id: 'T', path: [{ tag: 'outgoing' }], text: 'End' },
        { type: 'updateModelElement', id: 'Shadow', attributes: { name: 'unsafe' } },
        { type: 'updateModelElement', id: 'F', attributes: { targetRef: null } },
        create('T', { tag: 'documentation', attributes: { 'xmlns:x': 'urn:override' } }),
        create('T', { tag: 'property', attributes: { 'a="1" b': 'x' } }),
        create('T', { tag: 'property', xsiType: 'tUserTask' }),
        create('T', { tag: 'property', attributes: { itemSubjectRef: 'bad:Item' } }),
        create('T', { tag: 'ioSpecification', children: [{ tag: 'inputSet' }] }),
        create('T', { tag: 'standardLoopCharacteristics', attributes: { loopMaximum: '2.5' } }),
        create(undefined, { tag: 'timerEventDefinition', children: [{ tag: 'timeDate' }, { tag: 'timeCycle' }] }),
      ]) {
        assert.throws(() => editor.applyBatch([add, bad]), JSON.stringify(bad));
        assert.deepEqual(editor.state(), state);
      }
    } finally { editor.dispose(); }
  });
}
