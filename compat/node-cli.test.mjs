import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const cliBin = join(root, 'dist', 'cli', 'bpmn.mjs');

function runCli(args, { cwd = root, input = undefined } = {}) {
  try {
    const stdout = execFileSync(process.execPath, [cliBin, ...args], {
      cwd,
      encoding: 'utf8',
      input,
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    return {
      status: error.status ?? 1,
      stdout: error.stdout ?? '',
      stderr: error.stderr ?? '',
    };
  }
}

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'bpmn-node-cli-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('Node CLI (M1A + M1B + M1C)', () => {
  it('supports --help, --version, and returns exit code 2 on invalid usage', () => {
    const help = runCli(['--help']);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /Usage: bpmn /);
    assert.match(help.stdout, /bpmn apply /);
    assert.match(help.stdout, /bpmn diff /);

    const version = runCli(['--version']);
    assert.equal(version.status, 0);
    assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+/);

    const empty = runCli([]);
    assert.equal(empty.status, 2);

    const unknown = runCli(['does-not-exist']);
    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /Unknown command/);
  });

  it('reports CLI capabilities in JSON and text formats', () => {
    const res = runCli(['capabilities', '--json']);
    assert.equal(res.status, 0);
    const data = JSON.parse(res.stdout);
    assert.equal(data.ok, true);
    assert.equal(data.cli, 'bpmn');
    assert.equal(data.package, '@f12o/bpmn');
    assert.equal(data.sourceOfTruth, 'bpmn');
    assert.deepEqual(data.engines, ['js', 'wasm']);
    assert.equal(data.revision.algorithm, 'sha256');
    assert.equal(data.validation.strictTreatsWarningsAsErrors, true);
    assert.equal(data.commands.init.available, true);
    assert.equal(data.commands.inspect.includesRevision, true);
    assert.equal(data.commands.apply.available, true);
    assert.equal(data.commands.apply.supportsExpectRevision, true);
    assert.equal(data.commands.apply.preservesExistingDiByDefault, true);
    assert.equal(data.commands.diff.available, true);
    assert.equal(data.commands.diff.supportsSummary, true);
    assert.equal(data.commands.diff.supportsSvg, true);
    assert.equal(data.svgIsDerivedArtifact, true);
    assert.equal(data.commands.render.available, true);
    assert.equal(data.commands.fmt.available, true);
    assert.equal(data.commands.normalize.available, true);
    assert.equal(data.commands.compare.available, true);
    assert.equal(data.commands.layout.available, true);
    assert.equal(data.commands.lint.available, true);
    assert.equal(data.commands.schema.available, true);
    assert.equal(data.operations.commandCount, 44);
    assert.equal(data.operations.editorMethodCount, 4);

    const text = runCli(['capabilities']);
    assert.equal(text.status, 0);
    assert.match(text.stdout, /bpmn \(@f12o\/bpmn@/);
  });

  it('exposes explicit CliOperation schema distinguishing Command[] and Editor methods', () => {
    const allRes = runCli(['schema', 'commands']);
    assert.equal(allRes.status, 0);
    const all = JSON.parse(allRes.stdout);
    assert.equal(all.ok, true);
    assert.equal(all.format, 'CliOperation');
    assert.equal(all.counts.total, all.counts.command + all.counts.editorMethod);
    assert.equal(all.counts.command, 44);
    assert.equal(all.counts.editorMethod, 4);
    assert.equal(all.jsonSchema.type, 'array');
    assert.equal(all.jsonSchema.items.oneOf.length, all.counts.total);

    const cmdOnly = JSON.parse(runCli(['schema', 'commands', '--kind', 'command']).stdout);
    assert.equal(cmdOnly.counts.editorMethod, 0);
    assert.ok(cmdOnly.operations.every((op) => op.kind === 'command' && op.executor === 'Editor.applyBatch'));

    const methodOnly = JSON.parse(runCli(['schema', 'commands', '--kind', 'editorMethod']).stdout);
    assert.equal(methodOnly.counts.command, 0);
    assert.deepEqual(
      methodOnly.operations.map((op) => op.type),
      ['editor.moveSelection', 'editor.moveTaskGrowingSubprocess', 'editor.moveTaskToLane', 'editor.arrangeSelection'],
    );
    assert.ok(methodOnly.operations.every((op) => op.kind === 'editorMethod' && op.executor.startsWith('Editor.')));

    const single = JSON.parse(runCli(['schema', 'commands', '--name', 'editor.moveTaskToLane']).stdout);
    assert.equal(single.operations.length, 1);
    assert.equal(single.operations[0].kind, 'editorMethod');

    const missing = runCli(['schema', 'commands', '--name', 'noSuchOp']);
    assert.equal(missing.status, 1);
    assert.equal(JSON.parse(missing.stdout).diagnostics[0].code, 'unknown-operation');
  });

  it('initializes valid process and collaboration BPMN files without overwriting by default', () => {
    withTempDir((dir) => {
      const procFile = join(dir, 'order.bpmn');
      const initRes = runCli(['init', procFile, '--name', 'Order Flow']);
      assert.equal(initRes.status, 0);
      const initData = JSON.parse(initRes.stdout);
      assert.equal(initData.ok, true);
      assert.equal(initData.kind, 'process');
      assert.match(initData.revision, /^sha256:[0-9a-f]{64}$/);
      assert.ok(initData.diagramIds.length >= 1);

      const originalBytes = readFileSync(procFile);
      const dupRes = runCli(['init', procFile, '--name', 'Other']);
      assert.equal(dupRes.status, 1);
      assert.equal(JSON.parse(dupRes.stdout).diagnostics[0].code, 'file-exists');
      assert.deepEqual(readFileSync(procFile), originalBytes);

      const forceRes = runCli(['init', procFile, '--collaboration', '--name', 'Updated Pool', '--direction', 'TB', '--force']);
      assert.equal(forceRes.status, 0);
      const forceData = JSON.parse(forceRes.stdout);
      assert.equal(forceData.kind, 'collaboration');
      assert.notEqual(forceData.revision, initData.revision);

      const lintRes = runCli(['lint', procFile, '--semantics', '--diagram', '--schema', '--strict']);
      assert.equal(lintRes.status, 0, lintRes.stdout + lintRes.stderr);
      const lintData = JSON.parse(lintRes.stdout);
      assert.equal(lintData.ok, true);
      assert.equal(lintData.revision, forceData.revision);
    });
  });

  it('inspects BPMN models with deterministic revision using public model and drawDetailed APIs', () => {
    const fixture = join(root, 'compat', 'fixtures', 'lane-transfer.bpmn');
    const summaryRes = runCli(['inspect', fixture, '--summary']);
    assert.equal(summaryRes.status, 0);
    const summary = JSON.parse(summaryRes.stdout);
    assert.equal(summary.ok, true);
    assert.match(summary.revision, /^sha256:[0-9a-f]{64}$/);
    assert.ok(summary.counts.lanes >= 2);
    assert.ok(summary.counts.nodes >= 1);
    assert.ok(summary.nodes.some((n) => n.laneId !== null && n.di?.diKey));

    const fullRes = runCli(['inspect', fixture, '--full']);
    assert.equal(fullRes.status, 0);
    const full = JSON.parse(fullRes.stdout);
    assert.equal(full.revision, summary.revision);
    assert.ok(Array.isArray(full.model.elements));
    assert.ok(Array.isArray(full.diagrams));
    assert.ok(full.diagrams.length >= 1);

    withTempDir((dir) => {
      const copyPath = join(dir, 'copy.bpmn');
      const xml = readFileSync(fixture, 'utf8');
      writeFileSync(copyPath, xml);
      const rev1 = JSON.parse(runCli(['inspect', copyPath, '--summary']).stdout).revision;
      assert.equal(rev1, summary.revision);
      writeFileSync(copyPath, `${xml}\n`);
      const rev2 = JSON.parse(runCli(['inspect', copyPath, '--summary']).stdout).revision;
      assert.notEqual(rev2, rev1);
    });
  });

  it('enforces shared validation policy where --strict treats warnings as failures', () => {
    withTempDir((dir) => {
      const warnFixture = join(root, 'compat', 'fixtures', 'lint.bpmn');
      const nonStrict = runCli(['lint', warnFixture, 'recommended']);
      const nonStrictData = JSON.parse(nonStrict.stdout);
      assert.ok(nonStrictData.diagnostics.length > 0);

      const warnOnlyPath = join(dir, 'warn-only.bpmn');
      assert.equal(runCli(['init', warnOnlyPath]).status, 0);
      const baseXml = readFileSync(warnOnlyPath, 'utf8');
      const withWarning = baseXml.replace('<process ', '<message id="UnusedMsg" name="Unused"/>\n  <process ');
      writeFileSync(warnOnlyPath, withWarning);

      const loose = runCli(['lint', warnOnlyPath, '--preset', 'recommended']);
      const looseData = JSON.parse(loose.stdout);
      assert.equal(looseData.counts.error, 0);
      assert.ok(looseData.counts.warning > 0, `Expected warning(s), got: ${loose.stdout}`);
      assert.equal(loose.status, 0);
      assert.equal(looseData.ok, true);

      const strict = runCli(['lint', warnOnlyPath, '--preset', 'recommended', '--strict']);
      const strictData = JSON.parse(strict.stdout);
      assert.equal(strict.status, 1);
      assert.equal(strictData.ok, false);
      assert.equal(strictData.strict, true);
    });
  });

  it('applies mixed Command[] and Editor methods atomically with --expect-revision conflict detection', () => {
    withTempDir((dir) => {
      const fixture = join(root, 'compat', 'fixtures', 'lane-transfer.bpmn');
      const workFile = join(dir, 'lane-work.bpmn');
      copyFileSync(fixture, workFile);

      const initial = JSON.parse(runCli(['inspect', workFile, '--summary']).stdout);
      const taskNode = initial.nodes.find((n) => /task$/i.test(n.tag) && n.laneId && n.di?.diKey);
      const targetLane = initial.lanes.find((l) => l.id !== taskNode.laneId && l.di?.bounds);
      assert.ok(taskNode, 'Expected a task inside a lane');
      assert.ok(targetLane, 'Expected a second lane with bounds');

      const ops = [
        { type: 'setName', id: taskNode.id, name: 'Transferred Task' },
        {
          type: 'editor.moveTaskToLane',
          address: { diagramKey: taskNode.di.diagramKey, diKey: taskNode.di.diKey },
          laneId: targetLane.id,
          point: {
            x: targetLane.di.bounds.x + 80,
            y: targetLane.di.bounds.y + 40,
          },
        },
      ];

      // Dry-run does not mutate the file
      const bytesBeforeDryRun = readFileSync(workFile);
      const dryRes = runCli(['apply', workFile, '--ops', '-', '--expect-revision', initial.revision, '--dry-run'], {
        input: JSON.stringify(ops),
      });
      assert.equal(dryRes.status, 0, dryRes.stdout + dryRes.stderr);
      const dryData = JSON.parse(dryRes.stdout);
      assert.equal(dryData.ok, true);
      assert.equal(dryData.dryRun, true);
      assert.equal(dryData.applied.commands, 1);
      assert.equal(dryData.applied.editorMethods, 1);
      assert.deepEqual(readFileSync(workFile), bytesBeforeDryRun);

      // Real apply updates file atomically
      const applyRes = runCli(['apply', workFile, '--ops', '-', '--expect-revision', initial.revision], {
        input: JSON.stringify(ops),
      });
      assert.equal(applyRes.status, 0, applyRes.stdout + applyRes.stderr);
      const applyData = JSON.parse(applyRes.stdout);
      assert.equal(applyData.ok, true);
      assert.equal(applyData.beforeRevision, initial.revision);
      assert.notEqual(applyData.revision, initial.revision);

      const updated = JSON.parse(runCli(['inspect', workFile, '--summary']).stdout);
      const updatedTask = updated.nodes.find((n) => n.id === taskNode.id);
      assert.equal(updatedTask.name, 'Transferred Task');
      assert.equal(updatedTask.laneId, targetLane.id);

      // Stale --expect-revision fails and preserves bytes exactly
      const bytesAfterApply = readFileSync(workFile);
      const conflictRes = runCli(['apply', workFile, '--ops', '-', '--expect-revision', initial.revision], {
        input: JSON.stringify([{ type: 'setName', id: taskNode.id, name: 'Stale Write' }]),
      });
      assert.equal(conflictRes.status, 1);
      const conflictData = JSON.parse(conflictRes.stdout);
      assert.equal(conflictData.ok, false);
      assert.equal(conflictData.diagnostics[0].code, 'revision-mismatch');
      assert.equal(conflictData.expectedRevision, initial.revision);
      assert.equal(conflictData.actualRevision, applyData.revision);
      assert.deepEqual(readFileSync(workFile), bytesAfterApply);
    });
  });

  it('preserves original file byte-for-byte when apply fails on operation error or strict validation', () => {
    withTempDir((dir) => {
      const file = join(dir, 'guarded.bpmn');
      assert.equal(runCli(['init', file]).status, 0);
      const originalBytes = readFileSync(file);

      // 1. Failing operation mid-batch
      const badOpRes = runCli(['apply', file, '--ops', '-'], {
        input: JSON.stringify([
          { type: 'setName', id: 'Task_1', name: 'Temporary Name' },
          { type: 'setName', id: 'DoesNotExist', name: 'Boom' },
        ]),
      });
      assert.equal(badOpRes.status, 1);
      assert.equal(JSON.parse(badOpRes.stdout).ok, false);
      assert.deepEqual(readFileSync(file), originalBytes);

      // 2. Unknown operation type rejected before mutation
      const unknownOpRes = runCli(['apply', file, '--ops', '-'], {
        input: JSON.stringify([{ type: 'inventedOp', id: 'Task_1' }]),
      });
      assert.equal(unknownOpRes.status, 1);
      assert.equal(JSON.parse(unknownOpRes.stdout).diagnostics[0].code, 'unknown-operation');
      assert.deepEqual(readFileSync(file), originalBytes);

      // 3. Shared strict validation failure (warning-only under recommended --strict) preserves original bytes
      const warnOpRes = runCli(
        ['apply', file, '--ops', '-', '--preset', 'recommended', '--strict'],
        {
          input: JSON.stringify([
            {
              type: 'createModelElement',
              element: { tag: 'message', attributes: { id: 'UnusedMsg', name: 'Unused' } },
            },
          ]),
        },
      );
      assert.equal(warnOpRes.status, 1);
      const warnData = JSON.parse(warnOpRes.stdout);
      assert.equal(warnData.ok, false);
      assert.equal(warnData.validation.strict, true);
      assert.ok(warnData.validation.counts.warning > 0);
      assert.deepEqual(readFileSync(file), originalBytes);
    });
  });

  it('preserves human-adjusted coordinates, waypoints, labels, Pool, and Lane under --layout unless --regenerate is explicit', () => {
    withTempDir((dir) => {
      const file = join(dir, 'human-di.bpmn');
      const customXml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"',
        '  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"',
        '  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"',
        '  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"',
        '  id="Definitions_Human" targetNamespace="urn:human-di">',
        '  <collaboration id="Collab_1">',
        '    <participant id="Pool_1" name="Operations Pool" processRef="Proc_1"/>',
        '  </collaboration>',
        '  <process id="Proc_1" isExecutable="false">',
        '    <laneSet id="LaneSet_1">',
        '      <lane id="Lane_1" name="Front Desk">',
        '        <flowNodeRef>Start_1</flowNodeRef>',
        '        <flowNodeRef>Task_1</flowNodeRef>',
        '      </lane>',
        '      <lane id="Lane_2" name="Back Office">',
        '        <flowNodeRef>End_1</flowNodeRef>',
        '      </lane>',
        '    </laneSet>',
        '    <startEvent id="Start_1" name="Order Received"><outgoing>Flow_1</outgoing></startEvent>',
        '    <task id="Task_1" name="Check Order"><incoming>Flow_1</incoming><outgoing>Flow_2</outgoing></task>',
        '    <endEvent id="End_1" name="Done"><incoming>Flow_2</incoming></endEvent>',
        '    <sequenceFlow id="Flow_1" name="Submitted" sourceRef="Start_1" targetRef="Task_1"/>',
        '    <sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="End_1"/>',
        '  </process>',
        '  <bpmndi:BPMNDiagram id="Diagram_1">',
        '    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Collab_1">',
        '      <bpmndi:BPMNShape id="Pool_1_di" bpmnElement="Pool_1" isHorizontal="true">',
        '        <dc:Bounds x="115" y="75" width="710" height="340"/>',
        '      </bpmndi:BPMNShape>',
        '      <bpmndi:BPMNShape id="Lane_1_di" bpmnElement="Lane_1" isHorizontal="true">',
        '        <dc:Bounds x="145" y="75" width="680" height="170"/>',
        '      </bpmndi:BPMNShape>',
        '      <bpmndi:BPMNShape id="Lane_2_di" bpmnElement="Lane_2" isHorizontal="true">',
        '        <dc:Bounds x="145" y="245" width="680" height="170"/>',
        '      </bpmndi:BPMNShape>',
        '      <bpmndi:BPMNShape id="Start_1_di" bpmnElement="Start_1">',
        '        <dc:Bounds x="205" y="142" width="36" height="36"/>',
        '        <bpmndi:BPMNLabel>',
        '          <dc:Bounds x="183" y="186" width="84" height="18"/>',
        '        </bpmndi:BPMNLabel>',
        '      </bpmndi:BPMNShape>',
        '      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">',
        '        <dc:Bounds x="377" y="121" width="112" height="82"/>',
        '      </bpmndi:BPMNShape>',
        '      <bpmndi:BPMNShape id="End_1_di" bpmnElement="End_1">',
        '        <dc:Bounds x="633" y="311" width="36" height="36"/>',
        '        <bpmndi:BPMNLabel>',
        '          <dc:Bounds x="636" y="354" width="32" height="14"/>',
        '        </bpmndi:BPMNLabel>',
        '      </bpmndi:BPMNShape>',
        '      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">',
        '        <di:waypoint x="241" y="160"/>',
        '        <di:waypoint x="309" y="160"/>',
        '        <di:waypoint x="309" y="162"/>',
        '        <di:waypoint x="377" y="162"/>',
        '        <bpmndi:BPMNLabel>',
        '          <dc:Bounds x="282" y="138" width="58" height="14"/>',
        '        </bpmndi:BPMNLabel>',
        '      </bpmndi:BPMNEdge>',
        '      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2">',
        '        <di:waypoint x="489" y="162"/>',
        '        <di:waypoint x="561" y="162"/>',
        '        <di:waypoint x="561" y="329"/>',
        '        <di:waypoint x="633" y="329"/>',
        '      </bpmndi:BPMNEdge>',
        '    </bpmndi:BPMNPlane>',
        '  </bpmndi:BPMNDiagram>',
        '</definitions>',
        '',
      ].join('\n');
      writeFileSync(file, customXml);

      const beforeFull = JSON.parse(runCli(['inspect', file, '--full']).stdout);
      const beforeDrawing = beforeFull.diagrams[0].drawing;
      const shapeBounds = (drawing, id) => drawing.shapes.find((s) => s.id === id)?.bounds;
      const shapeLabelBounds = (drawing, id) => drawing.shapes.find((s) => s.id === id)?.label_bounds;
      const edgePoints = (drawing, id) => drawing.edges.find((e) => e.id === id)?.points;
      const edgeLabelBounds = (drawing, id) => drawing.edges.find((e) => e.id === id)?.label_bounds;

      // Apply a semantic edit with --layout (WITHOUT --regenerate)
      const applyRes = runCli(['apply', file, '--ops', '-', '--layout'], {
        input: JSON.stringify([{ type: 'setName', id: 'Task_1', name: 'Verify Order' }]),
      });
      assert.equal(applyRes.status, 0, applyRes.stdout + applyRes.stderr);
      const applyData = JSON.parse(applyRes.stdout);
      assert.equal(applyData.layout.applied, true);
      assert.equal(applyData.layout.regenerated, false);
      assert.equal(applyData.diff.geometryCount, 0);

      const afterFull = JSON.parse(runCli(['inspect', file, '--full']).stdout);
      const afterDrawing = afterFull.diagrams[0].drawing;

      // Pool, Lanes, human-adjusted shapes, waypoints, and label bounds must all remain intact
      assert.deepEqual(shapeBounds(afterDrawing, 'Pool_1'), shapeBounds(beforeDrawing, 'Pool_1'));
      assert.deepEqual(shapeBounds(afterDrawing, 'Lane_1'), shapeBounds(beforeDrawing, 'Lane_1'));
      assert.deepEqual(shapeBounds(afterDrawing, 'Lane_2'), shapeBounds(beforeDrawing, 'Lane_2'));
      assert.deepEqual(shapeBounds(afterDrawing, 'Start_1'), shapeBounds(beforeDrawing, 'Start_1'));
      assert.deepEqual(shapeBounds(afterDrawing, 'Task_1'), shapeBounds(beforeDrawing, 'Task_1'));
      assert.deepEqual(shapeBounds(afterDrawing, 'End_1'), shapeBounds(beforeDrawing, 'End_1'));
      assert.deepEqual(shapeLabelBounds(afterDrawing, 'Start_1'), shapeLabelBounds(beforeDrawing, 'Start_1'));
      assert.deepEqual(edgePoints(afterDrawing, 'Flow_1'), edgePoints(beforeDrawing, 'Flow_1'));
      assert.deepEqual(edgeLabelBounds(afterDrawing, 'Flow_1'), edgeLabelBounds(beforeDrawing, 'Flow_1'));
      assert.deepEqual(edgePoints(afterDrawing, 'Flow_2'), edgePoints(beforeDrawing, 'Flow_2'));

      // --regenerate without ROOT_ID must fail with usage error (exit 2)
      const missingRegenRoot = runCli(['apply', file, '--ops', '-', '--regenerate'], {
        input: JSON.stringify([]),
      });
      assert.equal(missingRegenRoot.status, 2);
      assert.match(missingRegenRoot.stderr, /--regenerate requires a ROOT_ID/);

      // Explicit --regenerate <ROOT_ID> is allowed to re-layout
      const regenRes = runCli(['apply', file, '--ops', '-', '--regenerate', 'Collab_1'], {
        input: JSON.stringify([]),
      });
      assert.equal(regenRes.status, 0, regenRes.stdout + regenRes.stderr);
      const regenData = JSON.parse(regenRes.stdout);
      assert.equal(regenData.layout.regenerated, true);
      assert.equal(regenData.layout.rootId, 'Collab_1');
      assert.ok(regenData.diff.geometryCount > 0);
    });
  });

  it('computes structured diff --summary, --di-identity, and --xml between revisions', () => {
    withTempDir((dir) => {
      const beforeFile = join(dir, 'before.bpmn');
      const afterFile = join(dir, 'after.bpmn');
      assert.equal(runCli(['init', beforeFile]).status, 0);
      copyFileSync(beforeFile, afterFile);

      const applyRes = runCli(['apply', afterFile, '--ops', '-'], {
        input: JSON.stringify([
          { type: 'setName', id: 'Task_1', name: 'Approve Request' },
          { type: 'move', id: 'Task_1', x: 320, y: 140 },
        ]),
      });
      assert.equal(applyRes.status, 0, applyRes.stdout + applyRes.stderr);

      const summaryRes = runCli(['diff', beforeFile, afterFile, '--summary']);
      assert.equal(summaryRes.status, 0);
      const summary = JSON.parse(summaryRes.stdout);
      assert.equal(summary.ok, true);
      assert.equal(summary.changed, true);
      assert.match(summary.before.revision, /^sha256:[0-9a-f]{64}$/);
      assert.match(summary.after.revision, /^sha256:[0-9a-f]{64}$/);
      assert.notEqual(summary.before.revision, summary.after.revision);
      assert.ok(summary.semantic.some((c) => c.id === 'Task_1' && c.property === '@name' && c.after === 'Approve Request'));
      assert.ok(summary.geometry.some((c) => c.id === 'Task_1' && c.diKey));

      const diRes = runCli(['diff', beforeFile, afterFile, '--di-identity']);
      assert.equal(diRes.status, 0);
      const di = JSON.parse(diRes.stdout);
      assert.ok(Array.isArray(di.geometry) && di.geometry.length > 0);

      const xmlRes = runCli(['diff', beforeFile, afterFile, '--xml']);
      assert.equal(xmlRes.status, 0);
      assert.match(xmlRes.stdout, /Approve Request/);
    });
  });

  it('renders static, animated, interactive, and business-flow SVGs as derived artifacts', () => {
    withTempDir((dir) => {
      const fixture = join(root, 'compat', 'fixtures', 'intake.bpmn');

      const staticSvg = runCli(['render', fixture]);
      assert.equal(staticSvg.status, 0, staticSvg.stderr);
      assert.match(staticSvg.stdout, /<svg[\s>]/);

      const interactiveSvg = runCli(['render', fixture, '--animation', 'interactive', '--semantic-zoom', '--no-links']);
      assert.equal(interactiveSvg.status, 0, interactiveSvg.stderr);
      assert.match(interactiveSvg.stdout, /<svg[\s>]/);

      const autoplayOut = join(dir, 'animated.svg');
      const autoplayRes = runCli([
        'render', fixture,
        '--animation', 'autoplay',
        '--duration', '600',
        '--speed', '1.5',
        '--no-repeat',
        '--reduced-motion',
        '-o', autoplayOut,
      ]);
      assert.equal(autoplayRes.status, 0, autoplayRes.stdout + autoplayRes.stderr);
      const autoplayMeta = JSON.parse(autoplayRes.stdout);
      assert.equal(autoplayMeta.ok, true);
      assert.equal(autoplayMeta.derivedArtifact, 'svg');
      assert.equal(autoplayMeta.mode, 'autoplay');
      assert.match(readFileSync(autoplayOut, 'utf8'), /<svg[\s>]/);

      const bizFlowSvg = runCli(['render', fixture, '--profile', 'business-flow']);
      assert.equal(bizFlowSvg.status, 0, bizFlowSvg.stderr);
      assert.match(bizFlowSvg.stdout, /<svg[\s>]/);
    });
  });

  it('supports diff --format svg with animation options', () => {
    withTempDir((dir) => {
      const beforeFile = join(dir, 'before.bpmn');
      const afterFile = join(dir, 'after.bpmn');
      const diffSvgFile = join(dir, 'diff.svg');
      assert.equal(runCli(['init', beforeFile]).status, 0);
      copyFileSync(beforeFile, afterFile);
      assert.equal(
        runCli(['apply', afterFile, '--ops', '-'], {
          input: JSON.stringify([{ type: 'setName', id: 'Task_1', name: 'Reviewed Task' }]),
        }).status,
        0,
      );

      const diffSvgRes = runCli([
        'diff', beforeFile, afterFile,
        '--format', 'svg',
        '--animation', 'autoplay',
        '--duration', '500',
        '--reduced-motion',
        '-o', diffSvgFile,
      ]);
      assert.equal(diffSvgRes.status, 0, diffSvgRes.stdout + diffSvgRes.stderr);
      const meta = JSON.parse(diffSvgRes.stdout);
      assert.equal(meta.ok, true);
      assert.equal(meta.format, 'svg');
      assert.equal(meta.derivedArtifact, 'svg');
      assert.match(readFileSync(diffSvgFile, 'utf8'), /<svg[\s>]/);
    });
  });

  it('formats and normalizes BPMN files and business-flow views with --expect-revision support', () => {
    withTempDir((dir) => {
      const file = join(dir, 'raw.bpmn');
      const fixture = join(root, 'compat', 'fixtures', 'intake.bpmn');
      copyFileSync(fixture, file);

      const bizFmt = runCli(['fmt', file, '--profile', 'business-flow']);
      assert.equal(bizFmt.status, 0, bizFmt.stderr);
      const view = JSON.parse(bizFmt.stdout);
      assert.ok(Array.isArray(view.nodes));

      const normStdout = runCli(['normalize', '--interoperable', file]);
      assert.equal(normStdout.status, 0, normStdout.stderr);
      assert.match(normStdout.stdout, /<(?:bpmn:)?definitions/);

      const initRev = JSON.parse(runCli(['inspect', file, '--summary']).stdout).revision;
      const inPlace = runCli(['fmt', file, '--in-place', '--expect-revision', initRev]);
      assert.equal(inPlace.status, 0, inPlace.stdout + inPlace.stderr);
      const inPlaceData = JSON.parse(inPlace.stdout);
      assert.equal(inPlaceData.ok, true);

      const checkAfter = runCli(['fmt', file, '--check']);
      assert.equal(checkAfter.status, 0, checkAfter.stdout + checkAfter.stderr);
      assert.equal(JSON.parse(checkAfter.stdout).changed, false);
    });
  });

  it('compares As-Is and To-Be processes in json, md, and svg formats', () => {
    withTempDir((dir) => {
      const asIs = join(dir, 'as-is.bpmn');
      const toBe = join(dir, 'to-be.bpmn');
      assert.equal(runCli(['init', asIs, '--name', 'As-Is Process']).status, 0);
      copyFileSync(asIs, toBe);
      assert.equal(
        runCli(['apply', toBe, '--ops', '-'], {
          input: JSON.stringify([{ type: 'setName', id: 'Task_1', name: 'Automated Verification' }]),
        }).status,
        0,
      );

      const jsonRes = runCli([
        'compare', asIs, toBe,
        '--monthly-volume', '100',
        '--hourly-rate', '4000',
        '--currency', 'JPY',
      ]);
      assert.equal(jsonRes.status, 0, jsonRes.stdout + jsonRes.stderr);
      const cmp = JSON.parse(jsonRes.stdout);
      assert.ok(cmp.metrics && cmp.effort);
      assert.equal(cmp.effort.currency, 'JPY');

      const mdRes = runCli(['compare', asIs, toBe, '--format', 'md']);
      assert.equal(mdRes.status, 0, mdRes.stderr);
      assert.ok(mdRes.stdout.length > 0);

      const svgFile = join(dir, 'compare.svg');
      const svgRes = runCli(['compare', asIs, toBe, '--format', 'svg', '-o', svgFile]);
      assert.equal(svgRes.status, 0, svgRes.stdout + svgRes.stderr);
      assert.equal(JSON.parse(svgRes.stdout).derivedArtifact, 'svg');
      assert.match(readFileSync(svgFile, 'utf8'), /<svg[\s>]/);
    });
  });

  it('runs standalone layout preserving DI by default and requiring ROOT_ID for --regenerate', () => {
    withTempDir((dir) => {
      const file = join(dir, 'layout.bpmn');
      assert.equal(runCli(['init', file]).status, 0);

      const missingRoot = runCli(['layout', file, '--regenerate']);
      assert.equal(missingRoot.status, 2);
      assert.match(missingRoot.stderr, /--regenerate requires a ROOT_ID/);

      const preserve = runCli(['layout', file, '--dry-run']);
      assert.equal(preserve.status, 0, preserve.stdout + preserve.stderr);
      const preserveData = JSON.parse(preserve.stdout);
      assert.equal(preserveData.layout.regenerated, false);
      assert.equal(preserveData.diff.geometryCount, 0);

      const regen = runCli(['layout', file, '--regenerate', 'Process_1', '--direction', 'TB', '-i']);
      assert.equal(regen.status, 0, regen.stdout + regen.stderr);
      const regenData = JSON.parse(regen.stdout);
      assert.equal(regenData.layout.regenerated, true);
      assert.equal(regenData.layout.rootId, 'Process_1');
    });
  });

  it('produces matching results across js and wasm engines', () => {
    const fixture = join(root, 'compat', 'fixtures', 'intake.bpmn');
    const jsInspect = JSON.parse(runCli(['--engine', 'js', 'inspect', fixture, '--summary']).stdout);
    const wasmInspect = JSON.parse(runCli(['--engine', 'wasm', 'inspect', fixture, '--summary']).stdout);
    assert.deepEqual(wasmInspect, jsInspect);

    const jsLint = JSON.parse(runCli(['--engine', 'js', 'lint', fixture, '--semantics']).stdout);
    const wasmLint = JSON.parse(runCli(['--engine', 'wasm', 'lint', fixture, '--semantics']).stdout);
    assert.deepEqual(wasmLint, jsLint);

    withTempDir((dir) => {
      const a = join(dir, 'a.bpmn');
      const b = join(dir, 'b.bpmn');
      assert.equal(runCli(['init', a]).status, 0);
      copyFileSync(a, b);
      const ops = JSON.stringify([{ type: 'setName', id: 'Task_1', name: 'Wasm Renamed' }]);
      assert.equal(runCli(['--engine', 'js', 'apply', a, '--ops', '-'], { input: ops }).status, 0);
      assert.equal(runCli(['--engine', 'wasm', 'apply', b, '--ops', '-'], { input: ops }).status, 0);
      assert.equal(readFileSync(a, 'utf8'), readFileSync(b, 'utf8'));
      const jsSvg = runCli(['--engine', 'js', 'render', a]).stdout;
      const wasmSvg = runCli(['--engine', 'wasm', 'render', b]).stdout;
      assert.equal(wasmSvg, jsSvg);
    });
  });
});

it('rejects conflicting check and write options before touching any file', () => {
  withTempDir(dir => {
    const file = join(dir, 'a.bpmn');
    assert.equal(runCli(['init', file]).status, 0);
    const original = readFileSync(file);
    for (const flags of [[], ['--profile', 'business-flow']]) {
      for (const write of [['-o', file], ['-i']]) {
        assert.equal(runCli(['fmt', file, ...flags, '--check', ...write]).status, 2);
        assert.deepEqual(readFileSync(file), original);
      }
    }
  });
});

it('writes the same JSON to stdout and the selected diff output', () => {
  withTempDir(dir => {
    const file = join(dir, 'a.bpmn');
    assert.equal(runCli(['init', file]).status, 0);
    for (const flags of [[], ['--summary'], ['--di-identity']]) {
      const out = join(dir, flags.join('') + 'result.json');
      const res = runCli(['diff', file, file, ...flags, '-o', out]);
      assert.equal(res.status, 0, res.stderr);
      assert.equal(readFileSync(out, 'utf8'), res.stdout);
    }
  });
});
