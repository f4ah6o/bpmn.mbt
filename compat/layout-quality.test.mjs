import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { layoutMetrics } from './layout-metrics.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const nodes = [['startEvent', 'Start'], ['exclusiveGateway', 'First'], ['exclusiveGateway', 'Second'],
  ['exclusiveGateway', 'Third'], ['task', 'Upper'], ['endEvent', 'UpperEnd'],
  ['task', 'Lower'], ['endEvent', 'LowerEnd'], ['task', 'Loop']];
const links = [['Start', 'First'], ['First', 'Second'], ['Second', 'Third'], ['Second', 'Upper'],
  ['Upper', 'UpperEnd'], ['Third', 'Lower'], ['Lower', 'LowerEnd'], ['Third', 'Loop'], ['Loop', 'First']];
const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><process id="P">
  ${nodes.map(([tag, id]) => `<${tag} id="${id}"/>`).join('')}
  ${links.map(([source, target], i) => `<sequenceFlow id="F${i}" sourceRef="${source}" targetRef="${target}"/>`).join('')}
  </process></definitions>`;

test('bounded rerouting removes crossings while retaining coverage and docking', () => {
  const root = mkdtempSync(join(tmpdir(), 'bpmn-crossings-'));
  const path = join(root, 'input.bpmn');
  try {
    writeFileSync(path, xml);
    const base = bpmn.layout({ xml }, { regenerate: true, rootId: 'P' });
    const metrics = layoutMetrics(base, bpmn.draw(base));
    assert.deepEqual(metrics, { shapes: 9, edges: 9, overlaps: 0, outside: 0, undocked: 0, crossings: 0 });
    const cli = new URL('../dist/bin/bpmn', import.meta.url);
    assert.equal(execFileSync(cli.pathname, ['layout', path, '--regenerate', 'P'], { encoding: 'utf8' }), base.xml + '\n');
    for (const api of [bpmn, wasm]) {
      assert.equal(api.layout({ xml }, { regenerate: true, rootId: 'P' }).xml, base.xml);
      const authored = base.xml.replace(/<di:waypoint /, '<di:waypoint xmlns:extra="urn:edge" extra:preserve="yes" ');
      assert.equal(api.layout({ xml: authored }).xml, api.stringify({ xml: authored }));
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
