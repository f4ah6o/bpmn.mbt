import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BpmnModdle} from 'bpmn-moddle';
import {bpmn} from '../dist/bindings/js.mjs';
import {loadBpmn} from '../dist/bindings/wasm.mjs';

for (const [runtime,api] of [['js', bpmn], ['wasm', await loadBpmn(readFileSync('dist/bindings/core.wasm'))]]) {
  test(runtime+' linear procedure interchange', async () => {
    const {body,diagram,shapeAttributes} = api.procedureXml('P', [
      {id:'A',name:'A & B',nextLabel:'x < y',stores:[{k:1,storeId:'D',input:true}]},
      {id:'B',stores:[{k:2,storeId:'D',input:false}]},
    ]);
    assert.equal(shapeAttributes,'isExpanded="false"');
    const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:di="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:d="http://www.omg.org/spec/DD/20100524/DI" targetNamespace="urn:test"><dataStore id="D"/><process id="Root"><subProcess id="P">${body}</subProcess></process>${diagram}</definitions>`;
    const {warnings,elementsById:m} = await new BpmnModdle().fromXML(xml);
    assert.deepEqual(warnings,[]);
    assert.equal(m.A.name,'A & B');
    assert.equal(m.inner_A.name,'x < y');
    assert.equal(m.inner_A.targetRef,m.B);
    assert.equal(m.io_1.sourceRef[0],m.dbref_1);
    assert.equal(m.io_2.targetRef,m.dbref_2);
    assert.equal(m.plane_P.bpmnElement,m.P);
    assert.equal(m.s_B.bounds.y,226);
    assert.equal(m.edge_inner_A.waypoint.at(-1).y,226);
    assert.throws(()=>api.procedureXml('P',[{id:'A'},{id:'A'}]));
    assert.throws(()=>api.procedureXml('P',[{id:'A',x:NaN}]));
  });
}
