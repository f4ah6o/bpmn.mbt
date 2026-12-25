import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {bpmn} from '../dist/bindings/js.mjs';
import {loadBpmn} from '../dist/bindings/wasm.mjs';
import {validateSchema} from '../dist/bindings/schema.mjs';
import Ajv from 'ajv';

const file='compat/fixtures/BFV-001.bpmn';
const xml=readFileSync(file,'utf8');
const cli='dist/bin/bpmn';
const profile=['--profile','business-flow'];
const config=elements=>({version:'1.0',profile:'business-flow',elements});
const media='<dataObject id="D"/><dataObjectReference id="A" dataObjectRef="D"/>';
const objects=xml.replace(/<dataStoreReference id="A"[^>]+\/>/,media);

test('BFV-001: stable projection across native, JS and Wasm GC',async()=>{
  const expected=JSON.parse(execFileSync(cli,['fmt',file,...profile]));
  const svg=readFileSync('compat/fixtures/BFV-001.svg','utf8').trim();
  assert.equal(execFileSync(cli,['render',file,...profile],{encoding:'utf8'}).trim(),svg);
  assert.deepEqual(await validateSchema({xml}),{valid:true,errors:[]});
  for(const api of [bpmn,await loadBpmn(readFileSync('dist/bindings/core.wasm'))]){
    const doc=api.parse(xml);
    const initial=structuredClone(doc);
    const view=api.formatView(doc);
    assert.deepEqual(view,expected);
    assert.deepEqual(api.formatView(doc),view);
    assert.deepEqual(api.lint(doc,{preset:'business-flow'}),[]);
    assert.equal(api.renderView(doc),svg);
    assert.deepEqual(doc,initial);
    assert.deepEqual(view.lanes.map(l=>l.id),['L0','L2','L1']);
    assert.ok(view.lanes[2].system && view.lanes[2].x>640);
    assert.deepEqual(view.counts,{human:6,automatic:1,stores:2,paper:0,electronic:0});
    assert.equal(view.nodes.length,8);
    assert.deepEqual(view.nodes.filter(n=>n.members.length>1).map(n=>n.members),[['T1','T2'],['T3','T4','T5']]);
    const {A,B,S,T1,T3}=Object.fromEntries(view.nodes.map(n=>[n.id,n]));
    assert.deepEqual([S.lane,S.column,S.x,S.y],['L1','L2',370,372]);
    assert.deepEqual([A.x,B.x,A.y,B.y],[708,708,T1.y,T3.y]);
    assert.equal(B.y-S.y,146);
    assert.equal(S.y-A.y,146);
    assert.equal(view.edges.filter(e=>e.kind==='sequenceFlow'&&!e.omitted).length,5);
    const line=id=>view.edges.find(e=>e.id===id).points;
    assert.notEqual(line('RT3')[0][1],line('WT5')[0][1]);
    assert.equal(api.formatView(doc,{expanded:['T3']}).nodes.length,10);
    assert.equal(api.formatView(doc,{collapseProcedures:false}).nodes.length,11);
    assert.equal(api.formatView(doc,{optimizeServicePlacement:false}).nodes.find(n=>n.id==='S').column,'L1');
  }
});
test('media, handoffs, schema and conflicting annotations',()=>{
  const valid=new Ajv().compile(JSON.parse(readFileSync('bindings/business-flow.schema.json')));
  for(const medium of ['paper','electronic']){
    const options={config:config({A:{medium},T6:{operation:'send'}})};
    assert.ok(valid(options.config));
    const view=bpmn.formatView({xml:objects},options);
    assert.equal(view.counts[medium],1);
    assert.equal(view.edges.find(e=>e.id==='F2').omitted,'handoff:A');
    assert.ok(view.diagnostics.some(d=>d.code==='conflicting-view-metadata'));
    assert.ok(view.nodes.some(n=>n.id==='T2'));
    assert.match(bpmn.renderView({xml:objects},options),medium==='paper'?/fff3de/:/dfedff/);
    const guarded=objects.replace('sourceRef="T2" targetRef="S"/>','sourceRef="T2" targetRef="S"><conditionExpression>true</conditionExpression></sequenceFlow>');
    assert.ok(bpmn.lintView({xml:guarded},options).some(d=>d.code==='ambiguous-handoff'));
  }
  assert.ok(bpmn.lintView({xml:objects}).some(d=>d.code==='ambiguous-medium'));
  for(const elements of [{X:{}},{A:{medium:'bad'}},{A:{unknown:true}}]){
    assert.ok(bpmn.lintView({xml},{config:config(elements)}).some(d=>d.severity==='error'));
  }
  const view=bpmn.formatView({xml},{config:config({T1:{system:'A'},T2:{system:'B'}})});
  assert.ok(view.diagnostics.some(d=>d.code==='possible-reentry'));
  assert.ok(view.nodes.some(n=>n.id==='T2'));
  assert.equal(spawnSync(cli,['lint',file,...profile,'--unknown']).status,2);
});
test('loops, gateways, subprocesses and multiple pools without annotations',()=>{
  const source='<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:example"><process id="P"><exclusiveGateway id="G"/><task id="A"/><task id="B"/><subProcess id="X"><task id="Y"/></subProcess><sequenceFlow id="a" sourceRef="G" targetRef="A"/><sequenceFlow id="b" sourceRef="G" targetRef="B"/><sequenceFlow id="c" sourceRef="A" targetRef="X"/><sequenceFlow id="d" sourceRef="B" targetRef="X"/><sequenceFlow id="e" sourceRef="X" targetRef="G"/></process><process id="Q"><receiveTask id="R"/></process><collaboration id="C"><participant id="U" processRef="P"/><participant id="V" processRef="Q"/><messageFlow id="M" sourceRef="A" targetRef="R"/></collaboration></definitions>';
  const v=bpmn.formatView({xml:source});
  assert.equal(v.counts.human,4);
  assert.equal(v.lanes.length,2);
  assert.ok(v.edges.every(e=>e.points.length>=2));
  assert.equal(v.nodes.find(n=>n.id==='X').kind,'subProcess');
});

test('printing, scanning and handoff keep the two media distinct',()=>{
  const sample=objects.replace(/<dataStoreReference id="B"[^>]+\/>/,'<dataObject id="E"/><dataObjectReference id="B" dataObjectRef="E"/>')
    .replace('<serviceTask id="S"', '<task id="S"').replace('</serviceTask>','</task>');
  const opts={config:config({D:{medium:'paper'},B:{medium:'electronic'},T2:{operation:'print'},S:{operation:'scan'}})};
  const view=bpmn.formatView({xml:sample},opts);
  assert.deepEqual([view.counts.paper,view.counts.electronic],[1,1]);
  assert.equal(view.edges.find(e=>e.id==='F2').omitted,'handoff:A');
  assert.ok(view.nodes.find(n=>n.id==='A').y>view.nodes.find(n=>n.id==='T2').y);
  assert.ok(view.edges.find(e=>e.id==='F3').points.length);
  assert.equal(view.nodes.find(n=>n.id==='S').members.length,1);
});

test('CLI profile options, strict warnings and invalid metadata',async t=>{
  const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const dir=mkdtempSync(join(tmpdir(),'bfv-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const settings=join(dir,'view.json');
  const run=(...flags)=>spawnSync(cli,['lint',file,...profile,'--view-config',settings,...flags],{encoding:'utf8'});
  writeFileSync(settings,JSON.stringify(config({T6:{operation:'reentry'}})));
  assert.equal(run().status,0);
  assert.equal(run('--strict').status,1);
  writeFileSync(settings,JSON.stringify(config({T1:{system:'A'}})));
  assert.equal(run().status,0);
  assert.match(run().stdout,/missing-system-id/);
  writeFileSync(settings,JSON.stringify(config({X:{}})));
  assert.equal(run().status,1);
});

test('ambiguous service destination, mixed lane and unsafe text',()=>{
  const source=xml.replace('</process>','<sequenceFlow id="X" sourceRef="S" targetRef="T6"/></process>')
    .replace('<flowNodeRef>S</flowNodeRef>','<flowNodeRef>S</flowNodeRef><flowNodeRef>T2</flowNodeRef>')
    .replace('<flowNodeRef>T2</flowNodeRef>','')
    .replace('name="Task 6"','name="&lt;script&gt;&amp;&apos;"');
  const doc={xml:source};
  const codes=bpmn.lintView(doc).map(d=>d.code);
  assert.ok(codes.includes('ambiguous-service-placement'));
  assert.ok(codes.includes('ambiguous-system-lane'));
  assert.doesNotMatch(bpmn.renderView(doc),/<script>/);
});

test('localized procedures preserve source, line order and routed ports', async () => {
  const name='工程名'.repeat(14);
  const input=xml.replace('Task 4', name);
  const options={locale:'ja',fontSize:20};
  for (const api of [bpmn,await loadBpmn(readFileSync('dist/bindings/core.wasm'))]) {
    const doc={xml:input};
    const view=api.formatView(doc,options);
    assert.deepEqual(view,bpmn.formatView(doc,options));
    const n=view.nodes.find(n=>n.id==='T3');
    assert.deepEqual(n.steps,['Task 3',name,'Task 5']);
    assert.equal(n.lines.join(''),n.steps.join(''));
    assert.equal(n.label,'サブプロセス · 3手順');
    assert.ok(n.height>100);
    assert.equal(view.edges.find(e=>e.id==='F6').points[0][1], n.y+n.height);
    const svg=api.renderView(doc,options);
    assert.match(svg,/data-procedure='true'/);
    assert.match(svg,/サービスタスク/);
    assert.match(svg,/読込/);
    assert.ok(api.formatView(doc,{...options,expanded:['T3']}).nodes.some(n=>n.id==='T4'));
    assert.equal(doc.xml,input);
  }
});
