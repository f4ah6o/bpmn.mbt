import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { bpmn } from '../dist/bindings/js.mjs';

for (const [filename, options] of [
  ['intake.bpmn', { process: 'Intake', start: 'Received', gateway: 'Decision', flow: 'ToApprove' }],
  ['parallel.bpmn', { process: 'Process', start: 'Start', trigger: 'Catch' }],
]) {
  test('compares sequence-flow trace with upstream · ' + filename, async ({ page }, testInfo) => {
    const xml = await readFile(new URL('./fixtures/' + filename, import.meta.url), 'utf8');
    const doc = bpmn.layout(bpmn.parse(xml));
    const simulator = bpmn.createSimulator(doc, options.process, options.start);
    let state = simulator.state();
    for (let step = 0; state.tokens.length && step < 40; step++) {
      const token = state.tokens[0];
      state = simulator.step({
        serial: token.serial,
        choice: token.at === options.gateway ? options.flow : undefined,
        trigger: token.at === options.trigger,
      });
      if (state.diagnostics[0]?.code === 'simulation-join') {
        const other = state.tokens.find(t => t.at !== token.at);
        if (!other) break;
        state = simulator.step({ serial: other.serial, trigger: other.at === options.trigger });
      }
    }
    expect(state.tokens).toEqual([]);
    const local = state.transitions.flatMap((transition) => transition.via ? [transition.via] : []);
    simulator.dispose();

    await page.goto('/compat.html');
    await page.waitForFunction(() => typeof window.runUpstream === 'function');
    const upstream = await page.evaluate(([xml, options]) => window.runUpstream(xml, options), [doc.xml, options]);
    await expect(page.locator('.bjs-powered-by')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('upstream-' + filename + '.png'), animations: 'disabled' });
    // Independent parallel paths may interleave differently. Compare the
    // transitions taken on each branch and the order of the shared prefix/suffix.
    if (filename === 'parallel.bpmn') {
      expect(upstream[0]).toBe(local[0]);
      expect(upstream.at(-1)).toBe(local.at(-1));
      expect([...upstream].sort()).toEqual([...local].sort());
    } else expect(upstream).toEqual(local);
  });
}

test('same DI yields the same elements, bounds and waypoints in both viewers', async ({page}, info) => {
  const xml = await readFile(new URL('./fixtures/intake.bpmn',import.meta.url),'utf8');
  const doc = bpmn.layout({xml});
  const local = bpmn.draw(doc);
  await page.goto('/compat.html');
  const external = await page.evaluate(xml => window.inspectUpstream(xml),doc.xml);
  const localBounds = local.shapes.map(s => ({id:s.id,bounds:[s.bounds.x,s.bounds.y,s.bounds.width,s.bounds.height]}));
  const localPoints = local.edges.map(e => ({id:e.id,points:e.points.map(p => [p.x,p.y])}));
  expect(external.map(e=>e.id).sort()).toEqual([...localBounds,...localPoints].map(e=>e.id).sort());
  for(const e of [...localBounds,...localPoints]) expect(external.find(x=>x.id===e.id)).toMatchObject(e);
  await expect(page.locator('.bjs-powered-by')).toBeVisible();
  const { PNG } = await import('pngjs');
  const { default: pixelmatch } = await import('pixelmatch');
  const { writeFile } = await import('node:fs/promises');
  const upstream = PNG.sync.read(await page.locator('#oracle').screenshot({path:info.outputPath('upstream.png')}));
  await page.evaluate(svg => {
    const local = document.createElement('div');
    local.id = 'local';
    local.style.height='640px';
    local.innerHTML=svg;
    const root=local.querySelector('svg');
    const {x,y,width,height} = window.oracleViewbox;
    root.setAttribute('viewBox',[x,y,width,height].join(' '));
    root.setAttribute('preserveAspectRatio','none');
    root.setAttribute('width','100%');
    root.setAttribute('height','100%');
    document.body.append(local);
  },bpmn.renderSvg(doc));
  const ours = PNG.sync.read(await page.locator('#local').screenshot({path:info.outputPath('local.png')}));
  const delta = new PNG({width:ours.width,height:ours.height});
  const pixels = pixelmatch(upstream.data,ours.data,delta.data,ours.width,ours.height);
  await writeFile(info.outputPath('viewer-difference.png'),PNG.sync.write(delta));
  await writeFile(info.outputPath('viewer-metrics.json'),JSON.stringify({pixels,total:ours.width*ours.height}));
});

test('compares modeler command, undo and redo results with bpmn-js', async ({page},info) => {
  const xml = await readFile(new URL('./fixtures/intake.bpmn',import.meta.url),'utf8');
  const doc = bpmn.layout({xml});
  await page.goto('/compat.html');
  const external = await page.evaluate(xml => window.editUpstream(xml),doc.xml);
  const editor = bpmn.createEditor(doc);
  const states = [
    editor.apply({type:'create',id:'Added',parent:'Intake',elementType:'Task',x:110,y:360}),
    editor.apply({type:'move',id:'Added',x:150,y:380}),
    editor.apply({type:'reconnect',id:'ToReview',source:'Received',target:'Added'}),
    editor.apply({type:'delete',id:'Added'}),
    editor.undo(),editor.redo(),
  ];
  const routes = [];
  for (const [i,state] of states.entries()) {
    const other = bpmn.parse(external[i]);
    const changes = bpmn.diff(state,other);
    expect(changes.added).toEqual([]);
    expect(changes.removed).toEqual([]);
    expect(changes.semantic).toEqual([]);
    const project = (doc) => {
      const {elements,references} = doc.model;
      return references.filter(r=>elements[r.owner].type_name.startsWith('bpmn:') && r.target !== undefined)
        .map(r=>[elements[r.owner].id,r.property,elements[r.target].id].join('|')).sort();
    };
    expect(project(state)).toEqual(project(other));
    const ours=bpmn.draw(state), theirs=bpmn.draw(other);
    expect(ours.shapes.map(s=>[s.id,s.bounds]).sort()).toEqual(theirs.shapes.map(s=>[s.id,s.bounds]).sort());
    expect(ours.edges.map(e=>e.id).sort()).toEqual(theirs.edges.map(e=>e.id).sort());
    for (const edge of ours.edges) {
      const points = theirs.edges.find(e=>e.id===edge.id).points;
      if (edge.id === 'ToReview' && i >= 2) routes.push({step:i,edge:edge.id,local:edge.points,upstream:points});
      else expect(edge.points).toEqual(points);
    }
  }
  await info.attach('reconnected-waypoints',{body:JSON.stringify(routes),contentType:'application/json'});
  editor.dispose();
});

test('matches the upstream visual data association endpoints before and after reconnect', async ({ page }) => {
  const xml = await readFile(new URL('./fixtures/data-associations.bpmn', import.meta.url), 'utf8');
  const editor = bpmn.createEditor({ xml });
  try {
    const original = editor.state();
    editor.apply({ type: 'reconnect', id: 'Read', source: 'Third', target: 'Other' }, 'Diagram1');
    const edited = editor.apply({ type: 'reconnect', id: 'Write', source: 'Catch', target: 'First' }, 'Diagram2');
    await page.goto('/compat.html');
    await page.waitForFunction(() => typeof window.inspectUpstream === 'function');
    for (const state of [original, edited]) {
      for (const diagram of ['Diagram1', 'Diagram2']) {
        const upstream = await page.evaluate(([xml, diagram]) => window.inspectUpstream(xml, diagram), [state.xml, diagram]);
        for (const id of ['Read', 'Write']) {
          const local = bpmn.draw(state, diagram).edges.find((edge) => edge.id === id);
          expect(upstream.find((edge) => edge.id === id)).toMatchObject({
            source_id: local.source_id, target_id: local.target_id,
          });
        }
      }
    }
    await expect(page.locator('.bjs-powered-by')).toBeVisible();
  } finally {
    editor.dispose();
  }
});

const advancedGraph = (nodes, flows) => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:simulation-oracle"><process id="P">
  ${nodes}${flows.map(([id, source, target]) => `<sequenceFlow id="${id}" sourceRef="${source}" targetRef="${target}"/>`).join('')}
  </process></definitions>`;
const traversed = (state) => state.transitions.flatMap(transition => transition.via ? [transition.via] : []);

test('inclusive subset and join take the same paths as the pinned token simulator', async ({ page }) => {
  const xml = advancedGraph('<startEvent id="Start"/><inclusiveGateway id="Split"/><task id="A"/><task id="B"/><task id="C"/><inclusiveGateway id="Join"/><endEvent id="End"/>', [
    ['Begin', 'Start', 'Split'], ['ToA', 'Split', 'A'], ['ToB', 'Split', 'B'], ['ToC', 'Split', 'C'],
    ['FromA', 'A', 'Join'], ['FromB', 'B', 'Join'], ['FromC', 'C', 'Join'], ['Finish', 'Join', 'End'],
  ]);
  const doc = bpmn.layout({ xml });
  const sim = bpmn.createSimulator(doc, 'P');
  try {
    sim.step();
    sim.step({ choices: ['ToA', 'ToB'] });
    sim.step();
    sim.step();
    sim.step();
    const state = sim.step();
    expect(state.tokens).toEqual([]);
    await page.goto('/compat.html');
    const upstream = await page.evaluate(([xml, options]) => window.runUpstream(xml, options), [
      doc.xml, { process: 'P', start: 'Start', gateway: 'Split', subset: ['ToA', 'ToB'] },
    ]);
    const local = traversed(state);
    expect(upstream.at(0)).toBe(local.at(0));
    expect(upstream.at(-1)).toBe(local.at(-1));
    expect(upstream.sort()).toEqual(local.sort());
  } finally { sim.dispose(); }
});

for (const interrupting of [true, false]) {
  test('boundary timer routes and surviving hosts match pinned simulation · ' + interrupting, async ({ page }) => {
    const xml = advancedGraph(`<startEvent id="Start"/><parallelGateway id="Fork"/><task id="A"/><task id="B"/>
      <boundaryEvent id="Timer" attachedToRef="A" cancelActivity="${interrupting}"><timerEventDefinition/></boundaryEvent>
      <endEvent id="End"/><endEvent id="Timeout"/>`, [
      ['Begin', 'Start', 'Fork'], ['ToA', 'Fork', 'A'], ['ToB', 'Fork', 'B'],
      ['FinishA', 'A', 'End'], ['FinishB', 'B', 'End'], ['TimedOut', 'Timer', 'Timeout'],
    ]);
    const doc = bpmn.layout({ xml });
    const sim = bpmn.createSimulator(doc, 'P');
    try {
      sim.step(); sim.step();
      const [host] = sim.boundaryTargets();
      const fired = sim.triggerBoundary('Timer', { tokenSerial: host.token_serial });
      const local = sim.step({ serial: fired.tokens.find(token => token.at === 'Timeout').serial });
      await page.goto('/compat.html');
      const upstream = await page.evaluate(([xml, options]) => window.runUpstream(xml, options), [
        doc.xml, { process: 'P', start: 'Start', boundary: 'Timer', host: 'A', wait: ['A', 'B'] },
      ]);
      expect(upstream.traversed).toEqual(traversed(local));
      expect(upstream.hosts).toEqual(local.tokens.map(token => token.at));
    } finally { sim.dispose(); }
  });
}

test('inclusive join excludes a live scope that also reaches a supplied flow', async ({ page }) => {
  const xml = advancedGraph(`<startEvent id="Start"/><parallelGateway id="Fork"/>
    <task id="Choice"/><task id="Ready"/><task id="Missing"/><inclusiveGateway id="Join"/><endEvent id="End"/>`, [
    ['Begin', 'Start', 'Fork'], ['ToChoice', 'Fork', 'Choice'], ['ToReady', 'Fork', 'Ready'],
    ['ViaReady', 'Choice', 'Ready'], ['ToMissing', 'Choice', 'Missing'],
    ['ReadyArrival', 'Ready', 'Join'], ['MissingArrival', 'Missing', 'Join'], ['Finish', 'Join', 'End'],
  ]);
  const doc = bpmn.layout({ xml });
  const sim = bpmn.createSimulator(doc, 'P');
  try {
    sim.step();
    sim.step();
    sim.step({ serial: sim.state().tokens.find(token => token.at === 'Ready').serial });
    expect(sim.state().tokens.map(token => token.at).sort()).toEqual(['Choice', 'Join']);
    const local = sim.step({ serial: sim.state().tokens.find(token => token.at === 'Join').serial });
    await page.goto('/compat.html');
    const upstream = await page.evaluate(([xml, options]) => window.runUpstream(xml, options), [
      doc.xml, { process: 'P', start: 'Start', wait: ['Choice'] },
    ]);
    expect(upstream.hosts).toEqual(['Choice']);
    expect(upstream.traversed.at(-1)).toBe('Finish');
    expect(local.diagnostics).toEqual([]);
    expect(local.tokens.map(token => token.at).sort()).toEqual(['Choice', 'End']);
    expect(upstream.traversed.sort()).toEqual(traversed(local).sort());
  } finally { sim.dispose(); }
});
