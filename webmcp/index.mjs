import {
  WEBMCP_SPEC_INFO,
  detectWebMCPSurface,
  isWebMCPSupported,
  registerToolsOnSurface,
  validateToolName,
} from './registry.mjs';
import {
  EDITING_TOOL_NAMES,
  READ_ONLY_TOOL_NAMES,
  WEBMCP_TOOL_NAMES,
  createWebMCPTools,
} from './tools.mjs';

export {
  EDITING_TOOL_NAMES,
  READ_ONLY_TOOL_NAMES,
  WEBMCP_SPEC_INFO,
  WEBMCP_TOOL_NAMES,
  createWebMCPTools,
  detectWebMCPSurface,
  isWebMCPSupported,
  validateToolName,
};

export function registerWebMCP(options = {}) {
  const mode = options.mode === 'read-only' ? 'read-only' : 'edit';
  const prefix = options.prefix ?? '';
  const tools = createWebMCPTools({ ...options, mode, prefix });
  const surfaceReg = registerToolsOnSurface(tools, {
    target: options.target,
    signal: options.signal,
    exposedTo: options.exposedTo,
  });

  let active = surfaceReg.supported;
  let currentMode = mode;

  const toolMap = new Map(tools.map((t) => [t.name, t]));
  for (const t of tools) {
    if (!toolMap.has(t.baseName)) toolMap.set(t.baseName, t);
  }

  return {
    supported: surfaceReg.supported,
    apiStyle: surfaceReg.apiStyle,
    get active() { return active; },
    get mode() { return currentMode; },
    prefix,
    tools,
    toolNames: tools.map((t) => t.name),
    pending: surfaceReg.pending,
    setMode(nextMode) {
      currentMode = nextMode === 'read-only' ? 'read-only' : 'edit';
      if (tools._runtimeState) tools._runtimeState.mode = currentMode;
    },
    async executeTool(name, input = {}, context = {}) {
      const tool = toolMap.get(name);
      if (!tool) {
        return { ok: false, tool: name, error: { code: 'unknown-tool', message: `Tool "${name}" is not registered in this WebMCP handle.` } };
      }
      return tool.execute(input, context);
    },
    getStatus() {
      return {
        supported: surfaceReg.supported,
        apiStyle: surfaceReg.apiStyle,
        active,
        mode: currentMode,
        prefix,
        registeredCount: active ? surfaceReg.registeredNames.length : 0,
        toolCount: tools.length,
        toolNames: tools.map((t) => t.name),
      };
    },
    dispose() {
      if (!active && !surfaceReg.supported) return;
      active = false;
      surfaceReg.dispose();
    },
  };
}
