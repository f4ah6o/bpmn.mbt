import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { bpmn as jsApi } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { computeRevision, getOperationsSchema, normalizeOperationsPayload } from '../dist/shared/index.mjs';
import {
  READ_ONLY_TOOL_NAMES,
  WEBMCP_TOOL_NAMES,
  EDITING_TOOL_NAMES,
  createWebMCPTools,
  detectWebMCPSurface,
  isWebMCPSupported,
  registerWebMCP,
} from '../dist/webmcp/index.mjs';

const execFileAsync = promisify(execFile);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = resolve(ROOT, 'dist/cli/bpmn.mjs');
const EXAMPLE_DIR = resolve(ROOT, 'examples/invoice-approval');

const SIMPLE_PROCESS = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Definitions_1" targetNamespace="urn:test">
  <bpmn:process id="Process_1" name="Simple Process" isExecutable="true">
    <bpmn:startEvent id="Start_1" name="Start" />
    <bpmn:userTask id="Task_1" name="Review" />
    <bpmn:endEvent id="End_1" name="Done" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Task_1" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="End_1" />
  </bpmn:process>
</bpmn:definitions>`;

function toolMap(tools) {
  return new Map(tools.map((tool) => [tool.baseName ?? tool.name, tool]));
}

describe('WebMCP integration (T1-T5)', () => {
  describe('T1: Registration, lifecycle, prefix, rollback, and graceful degradation', () => {
    it('degrades gracefully in Node.js / SSR without browser WebMCP surface', () => {
      assert.equal(isWebMCPSupported(), false);
      const surface = detectWebMCPSurface();
      assert.equal(surface.supported, false);
      assert.equal(surface.apiStyle, null);

      const editor = jsApi.createEditor(jsApi.layout(jsApi.parse(SIMPLE_PROCESS)));
      const reg = registerWebMCP({ api: jsApi, editor, mode: 'edit' });
      const status = reg.getStatus();
      assert.equal(status.supported, false);
      assert.equal(status.active, false);
      assert.equal(status.registeredCount, 0);
      assert.equal(reg.tools.length, WEBMCP_TOOL_NAMES.length);
      reg.dispose();
      reg.dispose(); // idempotent
      editor.dispose();
    });

    it('registers on W3C toolManager with AbortSignal, prefix, and read-only default', () => {
      const registered = new Map();
      const mockToolManager = {
        apiStyle: 'toolManager',
        registerTool(definition, options) {
          assert.ok(definition.naturalLanguageProperties, 'W3C toolManager expects naturalLanguageProperties');
          assert.ok(options?.signal instanceof AbortSignal, 'W3C toolManager expects AbortSignal');
          registered.set(definition.name, definition);
          options.signal.addEventListener('abort', () => registered.delete(definition.name));
        },
      };

      const editor = jsApi.createEditor(jsApi.layout(jsApi.parse(SIMPLE_PROCESS)));
      const reg = registerWebMCP({
        api: jsApi,
        editor,
        mode: 'read-only',
        prefix: 'acme_',
        target: mockToolManager,
      });

      assert.equal(reg.getStatus().supported, true);
      assert.equal(reg.getStatus().active, true);
      assert.equal(reg.getStatus().registeredCount, READ_ONLY_TOOL_NAMES.length);
      assert.ok(registered.has('acme_bpmn_inspect'));
      assert.ok(!registered.has('acme_bpmn_apply'));

      reg.dispose();
      assert.equal(registered.size, 0);
      assert.equal(reg.getStatus().active, false);
      editor.dispose();
    });

    it('registers on legacy navigator.modelContext and rolls back all tools on partial failure', () => {
      const registered = new Set();
      let count = 0;
      const mockLegacy = {
        registerTool(tool) {
          count += 1;
          if (count === 4) {
            throw new Error('Synthetic registration failure at tool 4');
          }
          registered.add(tool.name);
        },
        unregisterTool(name) {
          registered.delete(name);
        },
      };

      const editor = jsApi.createEditor(jsApi.layout(jsApi.parse(SIMPLE_PROCESS)));
      assert.throws(() => {
        registerWebMCP({
          api: jsApi,
          editor,
          mode: 'edit',
          target: mockLegacy,
        });
      }, /Synthetic registration failure/);

      assert.equal(registered.size, 0, 'all previously registered tools must be rolled back');
      editor.dispose();
    });

    it('blocks write tools with read-only-mode when includeWriteTools is true in read-only mode', async () => {
      const editor = jsApi.createEditor(jsApi.layout(jsApi.parse(SIMPLE_PROCESS)));
      const tools = toolMap(createWebMCPTools({
        api: jsApi,
        editor,
        mode: 'read-only',
        includeWriteTools: true,
      }));
      assert.equal(tools.size, WEBMCP_TOOL_NAMES.length);
      const res = await tools.get('bpmn_apply').execute({
        operations: [{ type: 'setName', id: 'Task_1', name: 'Blocked' }],
      });
      assert.equal(res.ok, false);
      assert.equal(res.error.code, 'read-only');
      editor.dispose();
    });
  });

  describe('T2: JS, Wasm-GC, and Node CLI parity on Invoice Approval scenario', () => {
    it('produces byte-identical revisions and diff summaries across JS WebMCP, Wasm-GC WebMCP, and CLI', async () => {
      const initialXml = await readFile(resolve(EXAMPLE_DIR, 'initial.bpmn'), 'utf8');
      const createOps = JSON.parse(await readFile(resolve(EXAMPLE_DIR, 'create-operations.json'), 'utf8'));
      const diffOps = JSON.parse(await readFile(resolve(EXAMPLE_DIR, 'insert-pdf-archive-operations.json'), 'utf8'));
      const expected = JSON.parse(await readFile(resolve(EXAMPLE_DIR, 'expected-result.json'), 'utf8'));

      // Both array and { operations: [...] } formats normalize identically
      assert.deepEqual(
        normalizeOperationsPayload(createOps.operations),
        normalizeOperationsPayload(createOps),
      );

      async function runWithEngine(api) {
        const editor = api.createEditor(api.parse(initialXml));
        const tools = toolMap(createWebMCPTools({ api, editor, mode: 'edit' }));
        const caps = await tools.get('bpmn_get_capabilities').execute({});
        assert.equal(caps.ok, true);
        assert.ok(caps.tools.includes('bpmn_apply'));

        const schema = await tools.get('bpmn_get_operation_schema').execute({ kind: 'all', includeHelpers: true });
        assert.equal(schema.ok, true);
        assert.equal(schema.total, getOperationsSchema({ includeHelpers: true }).total);

        const initial = await tools.get('bpmn_inspect').execute({ detail: 'summary' });
        const created = await tools.get('bpmn_apply').execute({
          operations: createOps.operations,
          expectedRevision: initial.revision,
          layout: true,
          direction: 'LR',
          validate: true,
          strict: false,
        });
        assert.equal(created.ok, true);

        const createdXml = (await tools.get('bpmn_export').execute({ format: 'bpmn' })).content;
        const createdSvg = (await tools.get('bpmn_export').execute({ format: 'svg' })).content;
        assert.ok(createdSvg.includes('<svg'));

        const updated = await tools.get('bpmn_apply').execute({
          operations: diffOps.operations,
          expectedRevision: created.revision,
          layout: true,
          direction: 'LR',
          validate: true,
          strict: false,
        });
        assert.equal(updated.ok, true);

        const diff = await tools.get('bpmn_diff').execute({ beforeXml: createdXml, mode: 'summary' });
        assert.equal(diff.ok, true);

        const analysis = await tools.get('bpmn_analyze').execute({ preset: 'recommended' });
        assert.equal(analysis.ok, true);

        editor.dispose();
        return {
          createdRevision: created.revision,
          updatedRevision: updated.revision,
          added: diff.added.map((e) => e.id).sort(),
          removed: diff.removed.map((e) => e.id).sort(),
        };
      }

      const jsResult = await runWithEngine(jsApi);
      const wasmApi = await loadBpmn(await readFile(resolve(ROOT, 'dist/bindings/core.wasm')));
      const wasmResult = await runWithEngine(wasmApi);

      assert.equal(jsResult.createdRevision, expected.createdRevision);
      assert.equal(jsResult.updatedRevision, expected.updatedRevision);
      assert.deepEqual(wasmResult, jsResult);

      // Verify Node CLI parity
      const dir = await mkdtemp(join(tmpdir(), 'bpmn-webmcp-cli-'));
      try {
        const work = join(dir, 'work.bpmn');
        await writeFile(work, initialXml, 'utf8');
        const createCli = JSON.parse((await execFileAsync(process.execPath, [
          CLI, 'apply', work,
          '--ops', resolve(EXAMPLE_DIR, 'create-operations.json'),
          '--layout', '--direction', 'LR',
        ])).stdout);
        assert.equal(createCli.revision, jsResult.createdRevision);

        const updateCli = JSON.parse((await execFileAsync(process.execPath, [
          CLI, 'apply', work,
          '--ops', resolve(EXAMPLE_DIR, 'insert-pdf-archive-operations.json'),
          '--layout', '--direction', 'LR',
        ])).stdout);
        assert.equal(updateCli.revision, jsResult.updatedRevision);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  });

  describe('T3: Atomicity, dryRun, conflict, host-reject, cancellation, and Undo/Redo', () => {
    it('supports dryRun, expectRevision conflict, mid-batch rollback, host rejection, abort, and single-step Undo/Redo', async () => {
      let allowEdits = true;
      const changes = [];
      const editor = jsApi.createEditor(jsApi.layout(jsApi.parse(SIMPLE_PROCESS)));
      const tools = toolMap(createWebMCPTools({
        api: jsApi,
        editor,
        mode: 'edit',
        host: {
          getEditor: () => editor,
          beforeCommit: () => (allowEdits ? { allow: true } : { allow: false, reason: 'Locked by review policy' }),
          onChange: (event) => changes.push(event),
        },
      }));

      const rev0 = computeRevision(editor.state().xml);

      // 1. dryRun does not mutate editor
      const dry = await tools.get('bpmn_apply').execute({
        operations: [{ type: 'setName', id: 'Task_1', name: 'Dry Run Name' }],
        dryRun: true,
      });
      assert.equal(dry.ok, true);
      assert.equal(dry.dryRun, true);
      assert.equal(computeRevision(editor.state().xml), rev0);
      assert.equal(editor.state().canUndo, false);

      // 2. expectRevision mismatch rejects without mutating
      const conflict = await tools.get('bpmn_apply').execute({
        operations: [{ type: 'setName', id: 'Task_1', name: 'Wrong Rev' }],
        expectedRevision: 'sha256:0000000000000000000000000000000000000000000000000000000000000000',
      });
      assert.equal(conflict.ok, false);
      assert.equal(conflict.error.code, 'revision-mismatch');
      assert.equal(computeRevision(editor.state().xml), rev0);

      // 3. Mid-batch failure rolls back atomically
      const midFail = await tools.get('bpmn_apply').execute({
        operations: [
          { type: 'setName', id: 'Task_1', name: 'Should Roll Back' },
          { type: 'setName', id: 'NonExistent_999', name: 'Boom' },
        ],
      });
      assert.equal(midFail.ok, false);
      assert.equal(computeRevision(editor.state().xml), rev0);
      assert.equal(editor.state().canUndo, false);

      // 4. Host beforeApply rejection
      allowEdits = false;
      const rejected = await tools.get('bpmn_apply').execute({
        operations: [{ type: 'setName', id: 'Task_1', name: 'Rejected' }],
      });
      assert.equal(rejected.ok, false);
      assert.equal(rejected.error.code, 'host-rejected');
      allowEdits = true;

      // 5. Aborted signal rejects cleanly
      const controller = new AbortController();
      controller.abort();
      await assert.rejects(
        () => tools.get('bpmn_apply').execute(
          { operations: [{ type: 'setName', id: 'Task_1', name: 'Aborted' }] },
          { signal: controller.signal },
        ),
        (err) => err?.name === 'AbortError',
      );
      assert.equal(computeRevision(editor.state().xml), rev0);

      // 6. Multi-op apply commits as ONE atomic Undo/Redo entry
      const applied = await tools.get('bpmn_apply').execute({
        operations: [
          { type: 'setName', id: 'Task_1', name: 'Updated Review' },
          { type: 'insertAfter', sourceId: 'Task_1', id: 'Task_2', elementType: 'ServiceTask', name: 'Notify', reconnectFlowId: 'Flow_2', outgoingFlowId: 'Flow_3' },
        ],
        expectedRevision: rev0,
        layout: true,
      });
      assert.equal(applied.ok, true);
      assert.notEqual(applied.revision, rev0);
      assert.equal(changes.length, 1);

      const undone = await tools.get('bpmn_undo').execute({});
      assert.equal(undone.ok, true);
      assert.equal(undone.undone, true);
      assert.equal(undone.revision, rev0);

      const redone = await tools.get('bpmn_redo').execute({});
      assert.equal(redone.ok, true);
      assert.equal(redone.redone, true);
      assert.equal(redone.revision, applied.revision);

      editor.dispose();
    });
  });

  describe('T4: Layout and DI preservation', () => {
    it('preserves human-adjusted coordinates under incremental layout and regenerates only when requested', async () => {
      const editor = jsApi.createEditor(jsApi.layout(jsApi.parse(SIMPLE_PROCESS)));
      const tools = toolMap(createWebMCPTools({ api: jsApi, editor, mode: 'edit' }));

      // Move Task_1 to custom coordinates
      const moved = await tools.get('bpmn_apply').execute({
        operations: [{ type: 'move', id: 'Task_1', x: 520, y: 310 }],
      });
      assert.equal(moved.ok, true);

      const beforePos = editor.drawDetailed().drawing.shapes.find((s) => s.id === 'Task_1').bounds;
      assert.equal(beforePos.x, 520);
      assert.equal(beforePos.y, 310);

      // Incremental layout preserves Task_1's manual position
      const renamed = await tools.get('bpmn_apply').execute({
        operations: [{ type: 'setName', id: 'Task_1', name: 'Renamed Task' }],
        layout: true,
      });
      assert.equal(renamed.ok, true);
      const preservedPos = editor.drawDetailed().drawing.shapes.find((s) => s.id === 'Task_1').bounds;
      assert.equal(preservedPos.x, 520);
      assert.equal(preservedPos.y, 310);

      // bpmn_layout with dryRun: true previews without mutating
      const revBeforeLayout = computeRevision(editor.state().xml);
      const layoutPreview = await tools.get('bpmn_layout').execute({ direction: 'TB', regenerateRootId: 'Process_1', dryRun: true });
      assert.equal(layoutPreview.ok, true);
      assert.equal(layoutPreview.dryRun, true);
      assert.equal(computeRevision(editor.state().xml), revBeforeLayout);

      // Explicit regenerateRootId: 'Process_1' recomputes layout
      const regenerated = await tools.get('bpmn_layout').execute({ direction: 'TB', regenerateRootId: 'Process_1', dryRun: false });
      assert.equal(regenerated.ok, true);
      assert.notEqual(regenerated.revision, revBeforeLayout);

      editor.dispose();
    });
  });

  describe('T5: Host adapter, custom palette, extensionElements round-trip, and diagram creation', () => {
    it('creates elements from host custom palette with extensionElements surviving XML round-trip', async () => {
      const editor = jsApi.createEditor(jsApi.layout(jsApi.parse(SIMPLE_PROCESS)));
      const palette = [
        {
          id: 'acme-webhook',
          label: 'Acme Webhook',
          bpmnType: 'ServiceTask',
          extensions: [
            {
              namespace: 'https://acme.example/bpmn',
              prefix: 'acme',
              element: 'webhook',
              attributes: { method: 'POST', retries: '3' },
            },
          ],
        },
      ];

      const tools = toolMap(createWebMCPTools({
        api: jsApi,
        mode: 'edit',
        host: {
          getEditor: () => editor,
          getSelection: () => ['Task_1'],
          getPalette: () => palette,
          getPermissions: () => ({ canEdit: true }),
        },
      }));

      // Selection reflects host
      const sel = await tools.get('bpmn_get_selection').execute({});
      assert.equal(sel.ok, true);
      assert.deepEqual(sel.selectedIds, ['Task_1']);

      // Capabilities expose custom palette
      const caps = await tools.get('bpmn_get_capabilities').execute({});
      assert.equal(caps.customPalette.length, 1);
      assert.equal(caps.customPalette[0].id, 'acme-webhook');

      // createFromPalette attaches extensionElements that survive XML round-trip
      const applied = await tools.get('bpmn_apply').execute({
        operations: [
          {
            type: 'createFromPalette',
            paletteId: 'acme-webhook',
            id: 'Task_Webhook',
            parent: 'Process_1',
            x: 340,
            y: 260,
          },
        ],
      });
      assert.equal(applied.ok, true);

      const exported = await tools.get('bpmn_export').execute({ format: 'bpmn' });
      assert.ok(exported.content.includes('acme:webhook'));
      assert.ok(exported.content.includes('method="POST"'));
      assert.ok(exported.content.includes('retries="3"'));

      // Round-trip through parse -> stringify preserves custom extension
      const reparsedXml = jsApi.stringify(jsApi.parse(exported.content));
      assert.ok(reparsedXml.includes('acme:webhook'));

      // bpmn_create_diagram initializes a clean collaboration diagram
      const createdDiagram = await tools.get('bpmn_create_diagram').execute({
        kind: 'collaboration',
        processId: 'Process_New',
        name: 'New Collaboration',
        direction: 'LR',
      });
      assert.equal(createdDiagram.ok, true);
      assert.ok(editor.state().xml.includes('Process_New'));

      editor.dispose();
    });
  });
});
