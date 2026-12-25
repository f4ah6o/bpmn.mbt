/**
 * WebMCP tool definitions and execution handlers over shared BPMN operations.
 */

import { bpmn as defaultJsBpmn } from '../bindings/js.mjs';
import {
  ALL_SHARED_OPERATIONS,
  COMMAND_OPERATIONS,
  EDITOR_METHOD_OPERATIONS,
  HELPER_OPERATIONS,
  VALID_PRESETS,
  analyzeDocument,
  computeRevision,
  createDiagramDocument,
  diffDocuments,
  errorFromException,
  getOperationsSchema,
  inspectDocument,
  isAbortError,
  runAtomicTransaction,
  runValidation,
} from '../shared/index.mjs';
import { WEBMCP_SPEC_INFO, validateToolName } from './registry.mjs';

export const READ_ONLY_TOOL_NAMES = Object.freeze([
  'bpmn_get_capabilities',
  'bpmn_get_operation_schema',
  'bpmn_inspect',
  'bpmn_get_selection',
  'bpmn_validate',
  'bpmn_analyze',
  'bpmn_diff',
  'bpmn_export',
]);

export const EDITING_TOOL_NAMES = Object.freeze([
  'bpmn_create_diagram',
  'bpmn_apply',
  'bpmn_layout',
  'bpmn_undo',
  'bpmn_redo',
]);

export const WEBMCP_TOOL_NAMES = Object.freeze([...READ_ONLY_TOOL_NAMES, ...EDITING_TOOL_NAMES]);

const AVAILABLE_ELEMENT_TYPES = Object.freeze([
  'StartEvent', 'EndEvent', 'IntermediateThrowEvent', 'IntermediateCatchEvent', 'BoundaryEvent',
  'Task', 'UserTask', 'ServiceTask', 'ScriptTask', 'ManualTask', 'BusinessRuleTask', 'SendTask', 'ReceiveTask',
  'SubProcess', 'CallActivity', 'Transaction', 'AdHocSubProcess',
  'ExclusiveGateway', 'ParallelGateway', 'InclusiveGateway', 'EventBasedGateway', 'ComplexGateway',
  'Participant', 'Lane', 'DataObjectReference', 'DataStoreReference', 'TextAnnotation', 'Group',
  'SequenceFlow', 'MessageFlow', 'Association', 'DataInputAssociation', 'DataOutputAssociation',
]);

const ERROR_OUTPUT_SCHEMA = {
  type: 'object',
  required: ['ok', 'error'],
  properties: {
    ok: { const: false },
    tool: { type: 'string' },
    error: {
      type: 'object',
      required: ['code', 'message'],
      properties: {
        code: { type: 'string' },
        message: { type: 'string' },
        diagnostics: { type: 'array', items: { type: 'object' } },
      },
    },
  },
};

function okOutputSchema(properties) {
  return {
    anyOf: [
      { type: 'object', required: ['ok'], properties: { ok: { const: true }, ...properties } },
      ERROR_OUTPUT_SCHEMA,
    ],
  };
}

function makeErrorResult(toolName, code, message, extra = {}) {
  return { ok: false, tool: toolName, error: { code, message, ...extra } };
}

function checkAborted(signal) {
  if (signal?.aborted) {
    const err = new Error('Tool execution was cancelled.');
    err.name = 'AbortError';
    throw err;
  }
}

function resolveHost(options = {}) {
  if (options.host && typeof options.host === 'object') return options.host;
  return {
    getEditor: () => options.editor ?? null,
    getSelection: () => (typeof options.getSelection === 'function' ? options.getSelection() : []),
    getPalette: () => (Array.isArray(options.palette) ? options.palette : []),
    getPermissions: () => options.permissions ?? null,
    beforeCommit: options.beforeCommit,
    onChange: options.onChange,
  };
}

function resolvePermissions(host, state) {
  const dynamicPerms = typeof host.getPermissions === 'function' ? (host.getPermissions() ?? {}) : {};
  const modeReadOnly = state.mode === 'read-only';
  const canEdit = !modeReadOnly && dynamicPerms.canEdit !== false;
  return {
    canEdit,
    allowCreateDiagram: canEdit && dynamicPerms.allowCreateDiagram !== false,
    allowApply: canEdit && dynamicPerms.allowApply !== false,
    allowLayout: canEdit && dynamicPerms.allowLayout !== false,
    allowUndoRedo: canEdit && dynamicPerms.allowUndoRedo !== false,
    allowedTools: Array.isArray(dynamicPerms.allowedTools) ? new Set(dynamicPerms.allowedTools) : null,
    deniedTools: Array.isArray(dynamicPerms.deniedTools) ? new Set(dynamicPerms.deniedTools) : null,
  };
}

function resolvePalette(host, options) {
  if (typeof host.getPalette === 'function') {
    const res = host.getPalette();
    if (Array.isArray(res)) return res;
  }
  return Array.isArray(options.palette) ? options.palette : [];
}

function resolveEditor(host, toolName) {
  const editor = typeof host.getEditor === 'function' ? host.getEditor() : null;
  if (!editor) {
    return { editor: null, error: makeErrorResult(toolName, 'no-active-editor', 'No active BPMN editor is currently attached.') };
  }
  return { editor, error: null };
}

function applyPrefix(prefix, baseName) {
  const fullName = prefix ? `${prefix}${baseName}` : baseName;
  validateToolName(fullName);
  return fullName;
}

export function createWebMCPTools(options = {}) {
  const api = options.api ?? defaultJsBpmn;
  const host = resolveHost(options);
  const prefix = options.prefix ?? '';
  const limits = {
    maxOperations: options.limits?.maxOperations ?? 500,
    maxXmlBytes: options.limits?.maxXmlBytes ?? 2 * 1024 * 1024,
  };
  const includeWriteTools = options.includeWriteTools ?? (options.mode !== 'read-only');
  const toolAllowList = Array.isArray(options.tools) ? new Set(options.tools) : null;
  const onToolEvent = typeof options.onToolEvent === 'function' ? options.onToolEvent : null;

  const runtimeState = {
    mode: options.mode === 'read-only' ? 'read-only' : 'edit',
    baselineXml: null,
    baselineRevision: null,
  };

  function captureBaseline(xml, revision) {
    if (runtimeState.baselineXml === null) {
      runtimeState.baselineXml = xml;
      runtimeState.baselineRevision = revision;
    }
  }

  function getLiveDocAndXml(editor) {
    const doc = editor.state();
    const xml = api.stringify(doc);
    const revision = computeRevision(xml);
    captureBaseline(xml, revision);
    return { doc, xml, revision };
  }

  function emitChange(event) {
    if (typeof host.onChange === 'function') host.onChange(event);
    if (typeof options.onChange === 'function' && options.onChange !== host.onChange) options.onChange(event);
  }

  function wrapTool(baseName, config, handler) {
    const fullName = applyPrefix(prefix, baseName);
    const isReadOnly = Boolean(config.readOnly);

    const execute = async (rawInput = {}, context = {}) => {
      const signal = context?.signal;
      const input = rawInput && typeof rawInput === 'object' ? rawInput : {};
      const startedAt = Date.now();
      try {
        checkAborted(signal);
        const perms = resolvePermissions(host, runtimeState);
        if (perms.allowedTools && !perms.allowedTools.has(baseName) && !perms.allowedTools.has(fullName)) {
          const denied = makeErrorResult(fullName, 'permission-denied', `Tool "${fullName}" is not permitted by host policy.`);
          onToolEvent?.({ tool: fullName, baseName, ok: false, durationMs: Date.now() - startedAt, result: denied });
          return denied;
        }
        if (perms.deniedTools && (perms.deniedTools.has(baseName) || perms.deniedTools.has(fullName))) {
          const denied = makeErrorResult(fullName, 'permission-denied', `Tool "${fullName}" is denied by host policy.`);
          onToolEvent?.({ tool: fullName, baseName, ok: false, durationMs: Date.now() - startedAt, result: denied });
          return denied;
        }
        if (!isReadOnly) {
          if (!perms.canEdit) {
            const ro = makeErrorResult(
              fullName,
              runtimeState.mode === 'read-only' ? 'read-only' : 'permission-denied',
              runtimeState.mode === 'read-only'
                ? `Cannot execute "${fullName}" while WebMCP integration is in read-only mode.`
                : `Host permissions disallow editing via "${fullName}".`,
            );
            onToolEvent?.({ tool: fullName, baseName, ok: false, durationMs: Date.now() - startedAt, result: ro });
            return ro;
          }
          if (baseName === 'bpmn_create_diagram' && !perms.allowCreateDiagram) {
            const res = makeErrorResult(fullName, 'permission-denied', 'Host permissions disallow creating diagrams.');
            onToolEvent?.({ tool: fullName, baseName, ok: false, durationMs: Date.now() - startedAt, result: res });
            return res;
          }
          if (baseName === 'bpmn_apply' && !perms.allowApply) {
            const res = makeErrorResult(fullName, 'permission-denied', 'Host permissions disallow applying operations.');
            onToolEvent?.({ tool: fullName, baseName, ok: false, durationMs: Date.now() - startedAt, result: res });
            return res;
          }
          if (baseName === 'bpmn_layout' && !perms.allowLayout) {
            const res = makeErrorResult(fullName, 'permission-denied', 'Host permissions disallow layout mutations.');
            onToolEvent?.({ tool: fullName, baseName, ok: false, durationMs: Date.now() - startedAt, result: res });
            return res;
          }
          if ((baseName === 'bpmn_undo' || baseName === 'bpmn_redo') && !perms.allowUndoRedo) {
            const res = makeErrorResult(fullName, 'permission-denied', 'Host permissions disallow undo/redo mutations.');
            onToolEvent?.({ tool: fullName, baseName, ok: false, durationMs: Date.now() - startedAt, result: res });
            return res;
          }
        }

        const result = await handler(input, { signal, perms, fullName, baseName });
        onToolEvent?.({ tool: fullName, baseName, ok: Boolean(result?.ok), durationMs: Date.now() - startedAt, result });
        return result;
      } catch (error) {
        if (isAbortError(error) || signal?.aborted) throw error;
        const diag = errorFromException(error, 'tool-execution-failed');
        const errResult = makeErrorResult(fullName, diag.code, diag.message, { diagnostics: [diag] });
        onToolEvent?.({ tool: fullName, baseName, ok: false, durationMs: Date.now() - startedAt, result: errResult });
        return errResult;
      }
    };

    return {
      name: fullName,
      baseName,
      title: config.title,
      description: config.description,
      inputSchema: config.inputSchema,
      outputSchema: config.outputSchema,
      annotations: { readOnlyHint: isReadOnly, untrustedContentHint: false, consequentialHint: !isReadOnly },
      execute,
    };
  }

  const allToolDefs = [
    wrapTool('bpmn_get_capabilities', {
      title: 'Get BPMN Capabilities',
      description: 'Return BPMN toolkit version, active mode, supported tools, shared operations, element types, layout directions, validation presets, export formats, custom palette items, and limits.',
      readOnly: true,
      inputSchema: { type: 'object', additionalProperties: false, properties: {} },
      outputSchema: okOutputSchema({ apiVersion: { type: 'string' }, mode: { type: 'string' }, tools: { type: 'array', items: { type: 'string' } } }),
    }, async () => {
      const palette = resolvePalette(host, options);
      const perms = resolvePermissions(host, runtimeState);
      return {
        ok: true,
        package: '@f12o/bpmn',
        apiVersion: '1.0',
        webmcpSpec: WEBMCP_SPEC_INFO,
        sourceOfTruth: 'bpmn',
        mode: runtimeState.mode,
        permissions: {
          canEdit: perms.canEdit,
          allowCreateDiagram: perms.allowCreateDiagram,
          allowApply: perms.allowApply,
          allowLayout: perms.allowLayout,
          allowUndoRedo: perms.allowUndoRedo,
        },
        tools: filteredTools.map((t) => t.name),
        operations: {
          commandCount: COMMAND_OPERATIONS.length,
          editorMethodCount: EDITOR_METHOD_OPERATIONS.length,
          helperCount: HELPER_OPERATIONS.length,
          totalCount: ALL_SHARED_OPERATIONS.length,
          helpers: HELPER_OPERATIONS.map((h) => h.type),
        },
        elementTypes: AVAILABLE_ELEMENT_TYPES,
        diagramTypes: ['process', 'collaboration'],
        layoutOptions: { directions: ['LR', 'RL', 'TB', 'BT'], preservesExistingDiByDefault: true, supportsRegenerateRootId: true },
        validationPresets: VALID_PRESETS,
        exportFormats: ['bpmn', 'xml', 'svg', 'json'],
        customPalette: palette.map((item) => ({
          id: item.id,
          label: item.label,
          description: item.description ?? null,
          bpmnType: item.bpmnType ?? 'Task',
          category: item.category ?? null,
          defaultProperties: item.defaultProperties ?? {},
        })),
        limits,
      };
    }),

    wrapTool('bpmn_get_operation_schema', {
      title: 'Get BPMN Operation Schema',
      description: 'Return the shared JSON Schema for supported BPMN operations (standard commands, editor.* methods, and high-level semantic helpers).',
      readOnly: true,
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          kind: { type: 'string', enum: ['all', 'command', 'editorMethod', 'helper'] },
          name: { type: 'string' },
          includeHelpers: { type: 'boolean' },
        },
      },
      outputSchema: okOutputSchema({ schemaVersion: { type: 'string' }, counts: { type: 'object' } }),
    }, async (input) => ({
      ok: true,
      ...getOperationsSchema({ kind: input.kind ?? 'all', name: input.name, includeHelpers: input.includeHelpers ?? true }),
    })),

    wrapTool('bpmn_inspect', {
      title: 'Inspect Active BPMN Diagram',
      description: 'Inspect the active BPMN 2.0 document with deterministic sha256 revision at summary, semantic, geometry, or full detail, optionally scoped to a diagramKey or elementId.',
      readOnly: true,
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          detail: { type: 'string', enum: ['summary', 'semantic', 'geometry', 'full'] },
          diagramKey: { type: 'string' },
          elementId: { type: 'string' },
        },
      },
      outputSchema: okOutputSchema({ revision: { type: 'string' } }),
    }, async (input, { fullName }) => {
      const { editor, error } = resolveEditor(host, fullName);
      if (error) return error;
      const { doc, revision } = getLiveDocAndXml(editor);
      return inspectDocument(api, doc, { detail: input.detail ?? 'summary', diagramKey: input.diagramKey, elementId: input.elementId, revision });
    }),

    wrapTool('bpmn_get_selection', {
      title: 'Get Current BPMN Selection',
      description: 'Return currently selected BPMN element IDs and metadata from the host editor.',
      readOnly: true,
      inputSchema: { type: 'object', additionalProperties: false, properties: {} },
      outputSchema: okOutputSchema({ revision: { type: 'string' }, selectedIds: { type: 'array', items: { type: 'string' } } }),
    }, async (_input, { fullName }) => {
      const { editor, error } = resolveEditor(host, fullName);
      if (error) return error;
      const { doc, revision } = getLiveDocAndXml(editor);
      const rawSelection = typeof host.getSelection === 'function' ? host.getSelection() : [];
      const selectedIds = Array.isArray(rawSelection) ? rawSelection.filter((id) => typeof id === 'string') : [];
      const elements = selectedIds.map((id) => inspectDocument(api, doc, { detail: 'summary', elementId: id, revision }).element);
      return { ok: true, revision, selectedIds, elements: elements.filter(Boolean) };
    }),

    wrapTool('bpmn_validate', {
      title: 'Validate BPMN Diagram',
      description: 'Run BPMN lint and validation checks (recommended, correctness, business-flow, semantics, diagram, appearance) with optional strict mode.',
      readOnly: true,
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          preset: { type: 'string', enum: ['recommended', 'correctness', 'business-flow', 'none'] },
          strict: { type: 'boolean' },
          semantics: { type: 'boolean' },
          diagram: { type: 'boolean' },
          appearance: { type: 'boolean' },
          schema: { type: 'boolean' },
          viewConfig: { type: 'object' },
        },
      },
      outputSchema: okOutputSchema({ revision: { type: 'string' }, valid: { type: 'boolean' } }),
    }, async (input, { fullName }) => {
      const { editor, error } = resolveEditor(host, fullName);
      if (error) return error;
      const { doc, revision } = getLiveDocAndXml(editor);
      const result = await runValidation(api, doc, {
        preset: input.preset ?? 'recommended',
        strict: Boolean(input.strict),
        semantics: input.semantics ?? true,
        diagram: input.diagram ?? true,
        appearance: Boolean(input.appearance),
        schema: Boolean(input.schema),
        viewConfig: input.viewConfig,
        schemaValidator: options.schemaValidator,
      });
      return { ...result, ok: true, revision, valid: result.ok, validationOk: result.ok };
    }),

    wrapTool('bpmn_analyze', {
      title: 'Analyze BPMN Process Structure',
      description: 'Analyze process structure: lane/participant counts, cross-lane handoffs, manual vs automated tasks, gateways, loops, unreachable nodes, data I/O, custom palette usage, and diagnostics.',
      readOnly: true,
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: { preset: { type: 'string', enum: ['recommended', 'correctness', 'business-flow', 'none'] } },
      },
      outputSchema: okOutputSchema({ revision: { type: 'string' }, metrics: { type: 'object' } }),
    }, async (input, { fullName }) => {
      const { editor, error } = resolveEditor(host, fullName);
      if (error) return error;
      const { doc, revision } = getLiveDocAndXml(editor);
      return analyzeDocument(api, doc, { preset: input.preset ?? 'recommended', palette: resolvePalette(host, options), revision });
    }),

    wrapTool('bpmn_diff', {
      title: 'Diff BPMN Revisions',
      description: 'Compare two BPMN XML versions (or compare the initial session baseline against the current active document) in summary, semantic, di-identity, xml, or standard mode.',
      readOnly: true,
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          beforeXml: { type: 'string' },
          afterXml: { type: 'string' },
          mode: { type: 'string', enum: ['summary', 'semantic', 'di-identity', 'xml', 'standard'] },
        },
      },
      outputSchema: okOutputSchema({ changed: { type: 'boolean' } }),
    }, async (input, { fullName }) => {
      const { editor, error } = resolveEditor(host, fullName);
      if (error) return error;
      const { doc: currentDoc, xml: currentXml } = getLiveDocAndXml(editor);
      const beforeXml = input.beforeXml ?? runtimeState.baselineXml ?? currentXml;
      const afterXml = input.afterXml ?? currentXml;
      const beforeRev = computeRevision(beforeXml);
      const afterRev = computeRevision(afterXml);
      const mode = input.mode ?? 'summary';
      if (mode === 'xml') return diffDocuments(api, null, null, { mode: 'xml', beforeXml, afterXml });
      const beforeDoc = beforeXml === currentXml ? currentDoc : api.parse(beforeXml);
      const afterDoc = afterXml === currentXml ? currentDoc : api.parse(afterXml);
      const diff = diffDocuments(api, beforeDoc, afterDoc, { mode, beforeRevision: beforeRev, afterRevision: afterRev });
      return mode === 'summary' || mode === 'semantic'
        ? diff
        : { ok: true, mode, beforeRevision: beforeRev, afterRevision: afterRev, diff };
    }),

    wrapTool('bpmn_export', {
      title: 'Export BPMN Diagram',
      description: 'Export the active BPMN document as BPMN 2.0 XML ("bpmn"/"xml"), rendered SVG ("svg"), or structured JSON ("json").',
      readOnly: true,
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          format: { type: 'string', enum: ['bpmn', 'xml', 'svg', 'json'] },
          diagramKey: { type: 'string' },
        },
      },
      outputSchema: okOutputSchema({ format: { type: 'string' }, revision: { type: 'string' } }),
    }, async (input, { fullName }) => {
      const { editor, error } = resolveEditor(host, fullName);
      if (error) return error;
      const { doc, xml, revision } = getLiveDocAndXml(editor);
      const format = input.format ?? 'bpmn';
      if (format === 'bpmn' || format === 'xml') {
        return { ok: true, format, revision, mimeType: 'application/xml', byteLength: new TextEncoder().encode(xml).length, content: xml };
      }
      if (format === 'svg') {
        const svg = input.diagramKey !== undefined ? api.renderSvg(doc, { diagramKey: input.diagramKey }) : api.renderSvg(doc);
        return { ok: true, format: 'svg', revision, mimeType: 'image/svg+xml', byteLength: new TextEncoder().encode(svg).length, content: svg };
      }
      const inspected = inspectDocument(api, doc, { detail: 'summary', diagramKey: input.diagramKey, revision });
      return { ok: true, format: 'json', revision, mimeType: 'application/json', content: inspected };
    }),

    wrapTool('bpmn_create_diagram', {
      title: 'Create New BPMN Diagram',
      description: 'Create a fresh BPMN 2.0 process or collaboration diagram (optionally with lanes and layout direction) and commit it atomically to the active editor.',
      readOnly: false,
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          kind: { type: 'string', enum: ['process', 'collaboration'] },
          processId: { type: 'string' },
          name: { type: 'string' },
          targetNamespace: { type: 'string' },
          direction: { type: 'string', enum: ['LR', 'RL', 'TB', 'BT'] },
          lanes: {
            type: 'array',
            items: {
              oneOf: [
                { type: 'string' },
                { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string' }, name: { type: 'string' } } },
              ],
            },
          },
          empty: { type: 'boolean' },
          expectedRevision: { type: 'string' },
          dryRun: { type: 'boolean' },
        },
      },
      outputSchema: okOutputSchema({ revision: { type: 'string' } }),
    }, async (input, { signal, fullName }) => {
      const { editor, error } = resolveEditor(host, fullName);
      if (error) return error;
      const { xml: beforeXml, revision: beforeRevision } = getLiveDocAndXml(editor);
      if (input.expectedRevision !== undefined && input.expectedRevision !== beforeRevision) {
        return makeErrorResult(fullName, 'revision-mismatch', `Revision mismatch: expected ${input.expectedRevision}, found ${beforeRevision}.`, {
          expectedRevision: input.expectedRevision,
          actualRevision: beforeRevision,
        });
      }
      checkAborted(signal);
      const collaboration = input.kind === 'collaboration';
      const created = createDiagramDocument(api, {
        collaboration,
        processId: input.processId ?? 'Process_1',
        name: input.name,
        targetNamespace: input.targetNamespace,
        direction: input.direction ?? 'LR',
        lanes: input.lanes,
        empty: Boolean(input.empty),
      });
      if (input.dryRun) {
        return { ok: true, dryRun: true, beforeRevision, revision: created.revision, changed: created.revision !== beforeRevision, kind: collaboration ? 'collaboration' : 'process', diagramIds: created.doc.diagramIds ?? [], xml: created.xml };
      }
      if (typeof host.beforeCommit === 'function') {
        const decision = await host.beforeCommit({ tool: fullName, beforeXml, afterXml: created.xml, beforeRevision, revision: created.revision, changed: created.revision !== beforeRevision });
        if (decision === false || (decision && typeof decision === 'object' && decision.allow === false)) {
          return makeErrorResult(fullName, 'host-rejected', decision?.reason ?? 'Host beforeCommit rejected diagram creation.');
        }
      }
      checkAborted(signal);
      const liveRev = computeRevision(api.stringify(editor.state()));
      if (liveRev !== beforeRevision) {
        return makeErrorResult(fullName, 'revision-mismatch', `Concurrent modification detected before commit: expected ${beforeRevision}, found ${liveRev}.`);
      }
      if (typeof editor.commitDocument === 'function') editor.commitDocument(created.doc);
      emitChange({ tool: fullName, beforeRevision, revision: created.revision, changed: created.revision !== beforeRevision, xml: created.xml, document: editor.state() });
      return { ok: true, dryRun: false, beforeRevision, revision: created.revision, changed: created.revision !== beforeRevision, kind: collaboration ? 'collaboration' : 'process', diagramIds: created.doc.diagramIds ?? [] };
    }),

    wrapTool('bpmn_apply', {
      title: 'Apply BPMN Operations Atomically',
      description: 'Apply an ordered batch of shared BPMN operations (standard commands, editor.* methods, and semantic helpers) atomically with optimistic concurrency (expectedRevision), optional dryRun, optional layout, and validation.',
      readOnly: false,
      inputSchema: {
        type: 'object',
        required: ['operations'],
        additionalProperties: false,
        properties: {
          operations: { type: 'array', items: { type: 'object' } },
          expectedRevision: { type: 'string' },
          dryRun: { type: 'boolean' },
          layout: { type: 'boolean' },
          regenerateRootId: { type: 'string' },
          direction: { type: 'string', enum: ['LR', 'RL', 'TB', 'BT'] },
          diagramId: { type: 'string' },
          diagramKey: { type: 'string' },
          preset: { type: 'string', enum: ['recommended', 'correctness', 'business-flow', 'none'] },
          strict: { type: 'boolean' },
          semantics: { type: 'boolean' },
          diagram: { type: 'boolean' },
          appearance: { type: 'boolean' },
          schema: { type: 'boolean' },
          viewConfig: { type: 'object' },
        },
      },
      outputSchema: okOutputSchema({ revision: { type: 'string' }, changed: { type: 'boolean' } }),
    }, async (input, { signal, fullName }) => {
      const { editor, error } = resolveEditor(host, fullName);
      if (error) return error;
      getLiveDocAndXml(editor);
      const tx = await runAtomicTransaction({
        api,
        editor,
        operations: input.operations,
        expectedRevision: input.expectedRevision,
        dryRun: Boolean(input.dryRun),
        layout: Boolean(input.layout),
        regenerateRootId: input.regenerateRootId,
        direction: input.direction,
        diagramId: input.diagramId,
        diagramKey: input.diagramKey,
        preset: input.preset ?? 'none',
        strict: Boolean(input.strict),
        semantics: input.semantics ?? true,
        diagram: input.diagram ?? true,
        appearance: Boolean(input.appearance),
        schema: Boolean(input.schema),
        viewConfig: input.viewConfig,
        schemaValidator: options.schemaValidator,
        palette: resolvePalette(host, options),
        allowHelpers: true,
        maxOperations: limits.maxOperations,
        maxXmlBytes: limits.maxXmlBytes,
        beforeCommit: host.beforeCommit,
        signal,
      });

      if (!tx.ok) {
        return makeErrorResult(fullName, tx.code ?? 'apply-failed', tx.diagnostics?.[0]?.message ?? 'Failed to apply BPMN operations.', {
          revision: tx.revision,
          ...(tx.expectedRevision !== undefined ? { expectedRevision: tx.expectedRevision } : {}),
          ...(tx.actualRevision !== undefined ? { actualRevision: tx.actualRevision } : {}),
          ...(tx.validation ? { validation: tx.validation } : {}),
          diagnostics: tx.diagnostics ?? [],
        });
      }

      if (!tx.dryRun && tx.changed) {
        emitChange({
          tool: fullName,
          beforeRevision: tx.beforeRevision,
          revision: tx.revision,
          changed: tx.changed,
          applied: tx.applied,
          diff: tx.diff,
          validation: tx.validation,
          xml: tx.xml,
          document: editor.state(),
        });
      }

      const { xml: _xml, ...publicTx } = tx;
      return publicTx;
    }),

    wrapTool('bpmn_layout', {
      title: 'Layout BPMN Diagram',
      description: 'Run BPMN auto-layout on the active document. Preserves existing DI coordinates by default unless regenerateRootId is explicitly provided.',
      readOnly: false,
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          direction: { type: 'string', enum: ['LR', 'RL', 'TB', 'BT'] },
          regenerateRootId: { type: 'string' },
          expectedRevision: { type: 'string' },
          dryRun: { type: 'boolean' },
        },
      },
      outputSchema: okOutputSchema({ revision: { type: 'string' }, changed: { type: 'boolean' } }),
    }, async (input, { signal, fullName }) => {
      const { editor, error } = resolveEditor(host, fullName);
      if (error) return error;
      getLiveDocAndXml(editor);
      const tx = await runAtomicTransaction({
        api,
        editor,
        operations: [],
        expectedRevision: input.expectedRevision,
        dryRun: Boolean(input.dryRun),
        layout: true,
        regenerateRootId: input.regenerateRootId,
        direction: input.direction,
        preset: 'none',
        semantics: false,
        diagram: false,
        maxXmlBytes: limits.maxXmlBytes,
        beforeCommit: host.beforeCommit,
        signal,
      });

      if (!tx.ok) {
        return makeErrorResult(fullName, tx.code ?? 'layout-failed', tx.diagnostics?.[0]?.message ?? 'Layout failed.', {
          revision: tx.revision,
          diagnostics: tx.diagnostics ?? [],
        });
      }

      if (!tx.dryRun && tx.changed) {
        emitChange({ tool: fullName, beforeRevision: tx.beforeRevision, revision: tx.revision, changed: tx.changed, layout: tx.layout, diff: tx.diff, xml: tx.xml, document: editor.state() });
      }

      const { xml: _xml, ...publicTx } = tx;
      return publicTx;
    }),

    wrapTool('bpmn_undo', {
      title: 'Undo Last BPMN Edit',
      description: 'Undo the most recent committed edit on the shared Editor undo stack.',
      readOnly: false,
      inputSchema: { type: 'object', additionalProperties: false, properties: { expectedRevision: { type: 'string' } } },
      outputSchema: okOutputSchema({ undone: { type: 'boolean' }, revision: { type: 'string' } }),
    }, async (input, { fullName }) => {
      const { editor, error } = resolveEditor(host, fullName);
      if (error) return error;
      const { revision: beforeRevision } = getLiveDocAndXml(editor);
      if (input.expectedRevision !== undefined && input.expectedRevision !== beforeRevision) {
        return makeErrorResult(fullName, 'revision-mismatch', `Revision mismatch: expected ${input.expectedRevision}, found ${beforeRevision}.`, {
          expectedRevision: input.expectedRevision,
          actualRevision: beforeRevision,
        });
      }
      const beforeState = editor.state();
      if (!beforeState.canUndo) {
        return { ok: true, undone: false, beforeRevision, revision: beforeRevision, changed: false, canUndo: false, canRedo: Boolean(beforeState.canRedo) };
      }
      const afterState = editor.undo();
      const { xml: afterXml, revision: afterRevision } = getLiveDocAndXml(editor);
      emitChange({ tool: fullName, beforeRevision, revision: afterRevision, changed: afterRevision !== beforeRevision, xml: afterXml, document: afterState });
      return { ok: true, undone: true, beforeRevision, revision: afterRevision, changed: afterRevision !== beforeRevision, canUndo: Boolean(afterState.canUndo), canRedo: Boolean(afterState.canRedo) };
    }),

    wrapTool('bpmn_redo', {
      title: 'Redo Undone BPMN Edit',
      description: 'Redo the most recently undone edit on the shared Editor redo stack.',
      readOnly: false,
      inputSchema: { type: 'object', additionalProperties: false, properties: { expectedRevision: { type: 'string' } } },
      outputSchema: okOutputSchema({ redone: { type: 'boolean' }, revision: { type: 'string' } }),
    }, async (input, { fullName }) => {
      const { editor, error } = resolveEditor(host, fullName);
      if (error) return error;
      const { revision: beforeRevision } = getLiveDocAndXml(editor);
      if (input.expectedRevision !== undefined && input.expectedRevision !== beforeRevision) {
        return makeErrorResult(fullName, 'revision-mismatch', `Revision mismatch: expected ${input.expectedRevision}, found ${beforeRevision}.`, {
          expectedRevision: input.expectedRevision,
          actualRevision: beforeRevision,
        });
      }
      const beforeState = editor.state();
      if (!beforeState.canRedo) {
        return { ok: true, redone: false, beforeRevision, revision: beforeRevision, changed: false, canUndo: Boolean(beforeState.canUndo), canRedo: false };
      }
      const afterState = editor.redo();
      const { xml: afterXml, revision: afterRevision } = getLiveDocAndXml(editor);
      emitChange({ tool: fullName, beforeRevision, revision: afterRevision, changed: afterRevision !== beforeRevision, xml: afterXml, document: afterState });
      return { ok: true, redone: true, beforeRevision, revision: afterRevision, changed: afterRevision !== beforeRevision, canUndo: Boolean(afterState.canUndo), canRedo: Boolean(afterState.canRedo) };
    }),
  ];

  // These opt-in tools operate on an external comparison, never on the editor.
  if (options.comparison) {
    const comparison = options.comparison;
    const tasks = (side) => side.elements.filter(e => e.category === 'task')
      .map(({id, name, role}) => ({id, name, role}));
    allToolDefs.push(wrapTool('bpmn_get_view_matches', {
      title: 'Inspect comparison tasks and matches',
      description: 'List task IDs, explicit matches, effective matches and changes for the active comparison.',
      readOnly: true,
      inputSchema: { type: 'object', additionalProperties: false, properties: {} },
      outputSchema: okOutputSchema({}),
    }, async () => {
      const { before, after, matches } = comparison.get();
      const diff = api.compareViewModels(before, after, { matches });
      return { ok: true, before: tasks(before), after: tasks(after), matches: matches.map(m => ({...m})),
        effective: diff.matches, changes: diff.changes, summary: diff.summary };
    }));
    if (comparison.setMatches) allToolDefs.push(wrapTool('bpmn_set_view_matches', {
      title: 'Set comparison task matches',
      description: 'Replace explicit one-to-one task matches. Use [] to restore automatic matching. Preview by default. Set dryRun to false to apply to this view only. Never edits BPMN XML.',
      readOnly: false,
      inputSchema: {
        type: 'object', required: ['matches'], additionalProperties: false,
        properties: {
          dryRun: { type: 'boolean', default: true },
          matches: { type: 'array', maxItems: limits.maxOperations, items: {
            type: 'object', additionalProperties: false, required: ['before', 'after'],
            properties: { before: { type: 'string' }, after: { type: 'string' } },
          } },
        },
      },
      outputSchema: okOutputSchema({}),
    }, async (input, { fullName, perms }) => {
      if (!perms.allowApply) return makeErrorResult(fullName, 'permission-denied', 'Applying matches is disabled.');
      if (!Array.isArray(input.matches) || input.matches.length > limits.maxOperations ||
          (input.dryRun !== undefined && typeof input.dryRun !== 'boolean'))
        return makeErrorResult(fullName, 'invalid-input', 'Expected a bounded matches array and optional boolean dryRun.');
      const { before, after } = comparison.get();
      const diff = api.compareViewModels(before, after, input);
      const dryRun = input.dryRun !== false;
      if (!dryRun) comparison.setMatches(input.matches.map(({before, after}) => ({before, after})));
      return { ok: true, dryRun, effective: diff.matches, changes: diff.changes, summary: diff.summary };
    }));
  }

  const filteredTools = allToolDefs.filter((tool) => {
    if (!includeWriteTools && !tool.annotations.readOnlyHint) return false;
    if (toolAllowList && !toolAllowList.has(tool.baseName) && !toolAllowList.has(tool.name)) return false;
    return true;
  });

  Object.defineProperty(filteredTools, '_runtimeState', { value: runtimeState, enumerable: false });
  return filteredTools;
}
