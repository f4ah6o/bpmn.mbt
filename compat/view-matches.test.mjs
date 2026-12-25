import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { registerWebMCP } from '../dist/webmcp/index.mjs';

const a = readFileSync('compat/fixtures/BFV-001.bpmn', 'utf8');
const b = a.replaceAll('T1', 'X1').replace('Task 1', 'Task X');
const matches = [{before:'T1', after:'X1'}];

test('explicit comparison pairs take precedence without rewriting either document', async () => {
  for (const api of [bpmn, await loadBpmn(readFileSync('dist/bindings/core.wasm'))]) {
    const left = api.parse(a), right = api.parse(b);
    const baseline = JSON.stringify([left,right]);
    const pair = api.compareViewXml(a,b,{matches});
    assert.deepEqual(api.compareViews(left,right,{matches}),pair);
    assert.equal(pair.summary.task.modified,1);
    assert.equal(pair.summary.task.added,0);
    assert.equal(api.compareViewXml(a,b).summary.task.added,1);
    const forced = api.compareViews(left,right,{matches:[{before:'T2',after:'X1'}]});
    assert.equal(new Map(forced.matches).get('T2'),'X1');
    assert.equal(JSON.stringify([left,right]),baseline);
    for (const bad of [[...matches,...matches],[{before:'A',after:'X1'}],[{before:'T1',after:'missing'}],null])
      assert.throws(()=>api.compareViews(left,right,{matches:bad}),TypeError);
  }
});

test('comparison runner previews, commits and clears external matches, respecting permissions', async () => {
  const before = bpmn.viewSnapshot(bpmn.parse(a)), after = bpmn.viewSnapshot(bpmn.parse(b));
  let saved = [];
  const comparison = { get:()=>({before,after,matches:saved}), setMatches(rows){saved=rows;} };
  const get = 'bpmn_get_view_matches', set = 'bpmn_set_view_matches';
  const reg = registerWebMCP({comparison, tools:[get,set]});
  assert.equal((await reg.executeTool(get)).before.length,7);
  assert.equal((await reg.executeTool(set,{matches})).summary.task.modified,1);
  assert.deepEqual(saved,[]);
  await reg.executeTool(set,{matches,dryRun:false});
  assert.deepEqual((await reg.executeTool(get)).matches,matches);
  assert.equal((await reg.executeTool(set,{matches:[...matches,...matches],dryRun:false})).ok,false);
  assert.deepEqual(saved,matches);
  reg.setMode('read-only');
  assert.equal((await reg.executeTool(set,{matches:[],dryRun:false})).ok,false);
  assert.deepEqual(saved,matches);
  reg.setMode('edit');
  await reg.executeTool(set,{matches:[],dryRun:false});
  assert.deepEqual(saved,[]);
  reg.dispose();
});
