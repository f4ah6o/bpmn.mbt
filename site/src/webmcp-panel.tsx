import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { bpmn, type Editor, type EditorState } from '../../dist/bindings/js.mjs';
import { computeRevision } from '../../dist/shared/index.mjs';
import {
  WEBMCP_TOOL_NAMES,
  detectWebMCPSurface,
  registerWebMCP,
  type WebMCPChangeEvent,
  type WebMCPMode,
  type WebMCPRegistration,
  type WebMCPToolEvent,
} from '../../dist/webmcp/index.mjs';

export interface WebMCPPanelProps {
  editorRef: { current: Editor };
  selectionRef: { current: { id: string; key: string }[] };
  state: EditorState;
  editable: boolean;
  workspaceMode: 'Modeler' | 'Viewer' | 'Compare';
  onExternalChange: (event: WebMCPChangeEvent) => void;
}

const DEFAULT_TOOL_INPUTS: Record<string, string> = {
  bpmn_get_capabilities: '{}',
  bpmn_get_operation_schema: '{"kind":"all","includeHelpers":true}',
  bpmn_inspect: '{"detail":"summary"}',
  bpmn_get_selection: '{}',
  bpmn_validate: '{"preset":"recommended","semantics":true,"diagram":true}',
  bpmn_analyze: '{"preset":"recommended"}',
  bpmn_diff: '{"mode":"summary"}',
  bpmn_export: '{"format":"bpmn"}',
  bpmn_create_diagram: '{"kind":"process","processId":"Process_1","name":"New Process","direction":"LR"}',
  bpmn_apply: '{"operations":[],"dryRun":true}',
  bpmn_layout: '{"direction":"LR","dryRun":true}',
  bpmn_undo: '{}',
  bpmn_redo: '{}',
};

export function WebMCPPanel({
  editorRef,
  selectionRef,
  state,
  editable,
  workspaceMode,
  onExternalChange,
}: WebMCPPanelProps) {
  const surface = useMemo(() => detectWebMCPSurface(), []);
  const [enabled, setEnabled] = useState(false);
  const [requestedMode, setRequestedMode] = useState<WebMCPMode>('read-only');
  const [selectedTool, setSelectedTool] = useState<string>('bpmn_inspect');
  const [inputJson, setInputJson] = useState<string>(DEFAULT_TOOL_INPUTS.bpmn_inspect);
  const [lastEvent, setLastEvent] = useState<WebMCPToolEvent | null>(null);
  const [runnerError, setRunnerError] = useState<string>('');
  const [running, setRunning] = useState(false);
  const [regStatus, setRegStatus] = useState<ReturnType<WebMCPRegistration['getStatus']> | null>(null);

  const effectiveMode: WebMCPMode = editable ? requestedMode : 'read-only';
  const revision = useMemo(() => computeRevision(state.xml), [state.xml]);

  const registrationRef = useRef<WebMCPRegistration | null>(null);
  const editableRef = useRef(editable);
  editableRef.current = editable;
  const requestedModeRef = useRef(requestedMode);
  requestedModeRef.current = requestedMode;
  const onExternalChangeRef = useRef(onExternalChange);
  onExternalChangeRef.current = onExternalChange;

  useEffect(() => {
    if (!enabled) {
      registrationRef.current?.dispose();
      registrationRef.current = null;
      setRegStatus(null);
      return;
    }

    const reg = registerWebMCP({
      api: bpmn,
      mode: effectiveMode,
      includeWriteTools: true,
      host: {
        getEditor: () => editorRef.current,
        getSelection: () => selectionRef.current.map((item) => item.id),
        getPermissions: () => ({ canEdit: editableRef.current && requestedModeRef.current === 'edit' }),
        onChange: (event) => onExternalChangeRef.current(event),
      },
      onToolEvent: (event) => setLastEvent(event),
    });
    registrationRef.current = reg;
    setRegStatus(reg.getStatus());

    return () => {
      reg.dispose();
      if (registrationRef.current === reg) registrationRef.current = null;
      setRegStatus(null);
    };
  }, [enabled, effectiveMode, editorRef, selectionRef]);

  const status = regStatus ?? {
    supported: surface.supported,
    apiStyle: surface.apiStyle,
    active: false,
    mode: effectiveMode,
    prefix: '',
    registeredCount: 0,
    toolCount: 0,
    toolNames: [],
  };

  async function runDirectTool() {
    setRunnerError('');
    let parsedInput: Record<string, unknown>;
    try {
      const parsed = inputJson.trim() ? JSON.parse(inputJson) : {};
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Tool input must be a JSON object.');
      }
      parsedInput = parsed as Record<string, unknown>;
    } catch (err) {
      setRunnerError(err instanceof Error ? err.message : String(err));
      return;
    }

    setRunning(true);
    try {
      let reg = registrationRef.current;
      let ephemeral = false;
      if (!reg) {
        reg = registerWebMCP({
          api: bpmn,
          mode: effectiveMode,
          includeWriteTools: true,
          host: {
            getEditor: () => editorRef.current,
            getSelection: () => selectionRef.current.map((item) => item.id),
            getPermissions: () => ({ canEdit: editableRef.current && requestedModeRef.current === 'edit' }),
            onChange: (event) => onExternalChangeRef.current(event),
          },
          onToolEvent: (event) => setLastEvent(event),
        });
        ephemeral = true;
      }
      await reg.executeTool(selectedTool, parsedInput);
      if (ephemeral) reg.dispose();
    } catch (err) {
      setRunnerError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  return (
    <section class="inspect-content" data-testid="webmcp-panel">
      <div class="stack">
        <div class="selection-title">
          <h2>WebMCP Agent Bridge</h2>
          <span data-testid="webmcp-support">
            {surface.supported ? `Supported (${surface.apiStyle})` : 'Browser WebMCP API not detected (direct runner active)'}
          </span>
        </div>

        <div class="button-group">
          <button
            type="button"
            data-testid="webmcp-toggle"
            aria-pressed={enabled}
            onClick={() => {
              if (enabled) {
                registrationRef.current?.dispose();
                registrationRef.current = null;
                setRegStatus(null);
                setEnabled(false);
              } else {
                setEnabled(true);
              }
            }}
          >
            {enabled ? 'Disable WebMCP' : 'Enable WebMCP'}
          </button>
          <select
            aria-label="WebMCP access mode"
            data-testid="webmcp-mode"
            value={effectiveMode}
            disabled={!editable}
            onChange={(event) => {
              const next = event.currentTarget.value === 'edit' ? 'edit' : 'read-only';
              setRequestedMode(next);
              if (registrationRef.current) {
                registrationRef.current.setMode(editable ? next : 'read-only');
                setRegStatus(registrationRef.current.getStatus());
              }
            }}
          >
            <option value="read-only">Read-only</option>
            <option value="edit">Edit</option>
          </select>
        </div>

        {!editable && (
          <small data-testid="webmcp-readonly-lock">
            Locked to read-only while Workbench is in {workspaceMode} mode.
          </small>
        )}

        <dl style={{ margin: 0, fontSize: '0.85rem' }}>
          <dt><strong>Status</strong></dt>
          <dd data-testid="webmcp-status" style={{ margin: '0 0 0.4rem 0' }}>
            {enabled
              ? (status.active ? `Registered (${status.registeredCount} tools)` : `Enabled in fallback mode (${status.toolCount} tools ready)`)
              : 'Disabled (0 registered)'}
          </dd>
          <dt><strong>Revision</strong></dt>
          <dd data-testid="webmcp-revision" style={{ margin: '0 0 0.4rem 0', wordBreak: 'break-all', fontFamily: 'monospace' }}>
            {revision}
          </dd>
          <dt><strong>Diagnostics</strong></dt>
          <dd style={{ margin: '0 0 0.4rem 0' }}>
            {state.diagnostics.length} parse diagnostic(s)
          </dd>
        </dl>

        <hr style={{ border: 0, borderTop: '1px solid var(--border, #d8dee9)', margin: '0.25rem 0' }} />

        <div class="stack">
          <label>
            Direct tool runner
            <select
              aria-label="WebMCP tool"
              data-testid="webmcp-tool-select"
              value={selectedTool}
              onChange={(event) => {
                const nextTool = event.currentTarget.value;
                setSelectedTool(nextTool);
                setInputJson(DEFAULT_TOOL_INPUTS[nextTool] ?? '{}');
              }}
            >
              {WEBMCP_TOOL_NAMES.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </label>

          <label>
            Input JSON
            <textarea
              data-testid="webmcp-tool-input"
              rows={6}
              style={{ fontFamily: 'monospace', fontSize: '0.8rem' }}
              value={inputJson}
              onInput={(event) => setInputJson(event.currentTarget.value)}
            />
          </label>

          <button type="button" data-testid="webmcp-run" disabled={running} onClick={runDirectTool}>
            {running ? 'Running...' : 'Run tool'}
          </button>

          {runnerError && <div class="notice error" role="alert" data-testid="webmcp-error">{runnerError}</div>}

          {lastEvent && (
            <div class="stack" data-testid="webmcp-last-result">
              <small>Last call: <strong>{lastEvent.tool}</strong> · {lastEvent.ok ? 'OK' : 'Error'} · {lastEvent.durationMs}ms</small>
              <pre
                data-testid="webmcp-output"
                style={{ margin: 0, maxHeight: '220px', overflow: 'auto', padding: '0.5rem', fontSize: '0.75rem', background: 'var(--surface-2, #f5f7fa)', borderRadius: '4px' }}
              >
                {JSON.stringify(lastEvent.result, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
