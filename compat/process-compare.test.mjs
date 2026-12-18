import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Ajv from 'ajv';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const cli = 'dist/bin/bpmn';

const asIsXml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:example">
  <process id="P_AsIs">
    <laneSet id="LS1">
      <lane id="L_Sales" name="Sales">
        <flowNodeRef>Start</flowNodeRef>
        <flowNodeRef>T_Draft</flowNodeRef>
        <flowNodeRef>T_Print</flowNodeRef>
      </lane>
      <lane id="L_Back" name="Back Office">
        <flowNodeRef>T_Reenter</flowNodeRef>
        <flowNodeRef>T_Approve</flowNodeRef>
        <flowNodeRef>End</flowNodeRef>
      </lane>
    </laneSet>
    <startEvent id="Start" name="Start"/>
    <userTask id="T_Draft" name="Draft Request"><documentation>Write on paper</documentation></userTask>
    <userTask id="T_Print" name="Print Request"/>
    <userTask id="T_Reenter" name="Reenter Request"/>
    <userTask id="T_Approve" name="Approve Request"/>
    <endEvent id="End" name="End"/>
    <dataObject id="D1"/>
    <dataObjectReference id="DO_Paper" name="Request Form" dataObjectRef="D1"/>
    <sequenceFlow id="F1" sourceRef="Start" targetRef="T_Draft"/>
    <sequenceFlow id="F2" sourceRef="T_Draft" targetRef="T_Print"/>
    <sequenceFlow id="F3" sourceRef="T_Print" targetRef="T_Reenter"/>
    <sequenceFlow id="F4" sourceRef="T_Reenter" targetRef="T_Approve"/>
    <sequenceFlow id="F5" sourceRef="T_Approve" targetRef="End"/>
  </process>
</definitions>`;

const toBeXml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:example">
  <process id="P_ToBe">
    <laneSet id="LS2">
      <lane id="L_Sales2" name="Sales">
        <flowNodeRef>Start2</flowNodeRef>
        <flowNodeRef>T_Draft2</flowNodeRef>
      </lane>
      <lane id="L_Mgr" name="Manager">
        <flowNodeRef>T_Approve2</flowNodeRef>
      </lane>
      <lane id="L_Sys" name="ERP">
        <flowNodeRef>S_Sync</flowNodeRef>
        <flowNodeRef>End2</flowNodeRef>
      </lane>
    </laneSet>
    <startEvent id="Start2" name="Start"/>
    <userTask id="T_Draft2" name="Draft Request"><documentation>Submit in web portal</documentation></userTask>
    <userTask id="T_Approve2" name="Approve Request"/>
    <serviceTask id="S_Sync" name="Sync to ERP"/>
    <endEvent id="End2" name="End"/>
    <dataObject id="D2"/>
    <dataObjectReference id="DO_Elec" name="Request Form" dataObjectRef="D2"/>
    <sequenceFlow id="G1" sourceRef="Start2" targetRef="T_Draft2"/>
    <sequenceFlow id="G2" sourceRef="T_Draft2" targetRef="T_Approve2"/>
    <sequenceFlow id="G3" sourceRef="T_Approve2" targetRef="S_Sync"/>
    <sequenceFlow id="G4" sourceRef="S_Sync" targetRef="End2"/>
  </process>
</definitions>`;

const compareOptions = {
  asIsConfig: {
    version: '1.0',
    profile: 'business-flow',
    elements: {
      T_Print: { operation: 'print' },
      T_Reenter: { operation: 'reentry', system: 'OldERP' },
      T_Approve: { operation: 'approve' },
      DO_Paper: { medium: 'paper' },
    },
  },
  toBeConfig: {
    version: '1.0',
    profile: 'business-flow',
    elements: {
      L_Sys: { role: 'system' },
      T_Approve2: { operation: 'approve', system: 'Portal' },
      S_Sync: { system: 'NewERP' },
      DO_Elec: { medium: 'electronic' },
    },
  },
  effort: {
    monthlyVolume: 600,
    hourlyRate: 3000,
    currency: 'JPY',
    defaultHumanMinutes: 10,
    defaultAutoMinutes: 0.5,
  },
  mapping: [
    {
      asIs: ['T_Print', 'T_Reenter'],
      toBe: ['S_Sync'],
      note: 'Automate ERP sync',
    },
  ],
};

test('compareProcesses, processMetrics, effort, suggestions, Markdown, and SVG match across native CLI, JS ESM, and Wasm-GC', async (t) => {
  const ajv = new Ajv();
  ajv.addSchema(
    JSON.parse(readFileSync('bindings/business-flow.schema.json', 'utf8')),
    'business-flow.schema.json',
  );
  const validate = ajv.compile(
    JSON.parse(readFileSync('bindings/process-compare.schema.json', 'utf8')),
  );
  assert.ok(validate(compareOptions));

  const dir = mkdtempSync(join(tmpdir(), 'bpmn-compare-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const asIsPath = join(dir, 'as-is.bpmn');
  const toBePath = join(dir, 'to-be.bpmn');
  const optionsPath = join(dir, 'compare.json');
  writeFileSync(asIsPath, asIsXml);
  writeFileSync(toBePath, toBeXml);
  writeFileSync(optionsPath, JSON.stringify(compareOptions));

  const cliJson = JSON.parse(
    execFileSync(cli, ['compare', asIsPath, toBePath, '--mapping', optionsPath], {
      encoding: 'utf8',
    }),
  );
  const cliMd = execFileSync(
    cli,
    ['compare', asIsPath, toBePath, '--mapping', optionsPath, '--format', 'md'],
    { encoding: 'utf8' },
  ).trim();
  const cliSvg = execFileSync(
    cli,
    ['compare', asIsPath, toBePath, '--mapping', optionsPath, '--format', 'svg'],
    { encoding: 'utf8' },
  ).trim();

  assert.match(cliSvg, /data-compare-panel='as-is'/);
  assert.match(cliSvg, /data-compare-panel='to-be'/);
  assert.match(cliSvg, /data-compare-kind='automated'/);
  assert.match(cliMd, /## Effort & Cost Estimate/);

  const cliFlags = JSON.parse(
    execFileSync(
      cli,
      [
        'compare',
        asIsPath,
        toBePath,
        '--monthly-volume',
        '600',
        '--hourly-rate',
        '3000',
        '--currency',
        'JPY',
      ],
      { encoding: 'utf8' },
    ),
  );
  assert.equal(cliFlags.effort.enabled, true);
  assert.equal(cliFlags.effort.monthly_volume, 600);
  assert.equal(cliFlags.effort.saved_cost_per_year, 7020000);

  const suggestAsIs = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:example:s">
    <process id="P1">
      <startEvent id="Start" name="Start"/>
      <userTask id="T_ApprovePaper" name="Approve Expense Request"/>
      <endEvent id="End" name="End"/>
      <sequenceFlow id="F1" sourceRef="Start" targetRef="T_ApprovePaper"/>
      <sequenceFlow id="F2" sourceRef="T_ApprovePaper" targetRef="End"/>
    </process>
  </definitions>`;
  const suggestToBe = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:example:s">
    <process id="P2">
      <startEvent id="Start" name="Start"/>
      <serviceTask id="S_ApproveAuto" name="Approve Expense Request Online"/>
      <endEvent id="End" name="End"/>
      <sequenceFlow id="G1" sourceRef="Start" targetRef="S_ApproveAuto"/>
      <sequenceFlow id="G2" sourceRef="S_ApproveAuto" targetRef="End"/>
    </process>
  </definitions>`;

  const wasm = await loadBpmn(readFileSync('dist/bindings/core.wasm'));
  for (const api of [bpmn, wasm]) {
    const asIsDoc = api.parse(asIsXml);
    const toBeDoc = api.parse(toBeXml);
    const metrics = api.processMetrics(asIsDoc, { config: compareOptions.asIsConfig });
    assert.equal(metrics.human_tasks, 4);
    assert.equal(metrics.reentries, 1);
    assert.equal(metrics.prints, 1);
    assert.equal(metrics.paper_objects, 1);

    const report = api.compareProcesses(asIsDoc, toBeDoc, compareOptions);
    assert.deepEqual(report, cliJson);
    assert.equal(report.metrics.delta.human_tasks, -2);
    assert.equal(report.metrics.delta.automatic_tasks, 1);
    assert.equal(report.metrics.delta.paper_objects, -1);
    assert.equal(report.metrics.delta.electronic_objects, 1);
    assert.equal(report.effort.enabled, true);
    assert.equal(report.effort.as_is_minutes_per_case, 40);
    assert.equal(report.effort.to_be_minutes_per_case, 20.5);
    assert.equal(report.effort.saved_hours_per_month, 195);
    assert.equal(report.effort.saved_cost_per_year, 7020000);
    assert.ok(
      report.correspondences.some(
        (c) =>
          c.source === 'explicit' &&
          c.kind === 'automated' &&
          c.tags.includes('reentry-eliminated'),
      ),
    );
    assert.ok(
      report.correspondences.some(
        (c) =>
          c.source === 'label' &&
          c.as_is[0] === 'T_Approve' &&
          c.to_be[0] === 'T_Approve2' &&
          c.tags.includes('lane-shift'),
      ),
    );
    assert.ok(
      report.transition_risks.some(
        (r) => r.code === 'new-system-access' && r.element_id === 'T_Approve2',
      ),
    );
    assert.ok(
      report.manual_updates.some(
        (m) => m.id === 'T_Approve2' && m.reason === 'lane-shift',
      ),
    );
    assert.equal(
      api.renderComparisonMarkdown(asIsDoc, toBeDoc, compareOptions).trim(),
      cliMd,
    );
    assert.equal(
      api.renderComparisonSvg(asIsDoc, toBeDoc, compareOptions).trim(),
      cliSvg,
    );

    const suggestReport = api.compareProcesses(
      api.parse(suggestAsIs),
      api.parse(suggestToBe),
    );
    assert.equal(suggestReport.suggested_mappings.length, 1);
    assert.deepEqual(suggestReport.suggested_mappings[0].as_is, ['T_ApprovePaper']);
    assert.deepEqual(suggestReport.suggested_mappings[0].to_be, ['S_ApproveAuto']);
    assert.equal(suggestReport.suggested_mappings[0].suggested_kind, 'automated');
    assert.ok(suggestReport.suggested_mappings[0].score >= 0.7);
  }

  const badMapping = join(dir, 'bad.json');
  writeFileSync(badMapping, JSON.stringify([{ asIs: ['NoSuch'], toBe: ['S_Sync'] }]));
  assert.equal(
    spawnSync(cli, ['compare', asIsPath, toBePath, '--mapping', badMapping]).status,
    1,
  );
  assert.equal(
    spawnSync(cli, ['compare', asIsPath, toBePath, '--format', 'xml']).status,
    2,
  );
});
