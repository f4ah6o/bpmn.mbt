/**
 * WebMCP browser surface detection and tool registration adapter.
 *
 * Targets the W3C Web Machine Learning CG WebMCP Draft (2026-12-22) and
 * Chrome 147-160 Origin Trial surfaces:
 *   1. `window.toolManager.registerTool({ name, naturalLanguageProperties, execute }, { signal, exposedTo })`
 *   2. `document.modelContext.registerTool({ name, description, inputSchema, outputSchema, annotations, execute }, { signal })`
 *   3. `navigator.modelContext.registerTool(...)` (legacy draft fallback)
 *
 * Never installs global polyfills and performs zero side effects on import.
 */

export const WEBMCP_SPEC_INFO = Object.freeze({
  spec: 'W3C WebML CG WebMCP Draft',
  verifiedDate: '2026-12-24',
  specUrl: 'https://webmachinelearning.github.io/webmcp/',
  supportedSurfaces: ['window.toolManager', 'document.modelContext', 'navigator.modelContext'],
});

const TOOL_NAME_REGEX = /^[A-Za-z0-9_.-]{1,128}$/;

export function validateToolName(name) {
  if (typeof name !== 'string' || !TOOL_NAME_REGEX.test(name)) {
    throw new RangeError(
      `Invalid WebMCP tool name "${String(name)}". Tool names must be 1-128 characters matching [A-Za-z0-9_.-].`,
    );
  }
  return name;
}

export function detectWebMCPSurface(explicitTarget = undefined) {
  if (explicitTarget && typeof explicitTarget === 'object' && typeof explicitTarget.registerTool === 'function') {
    const apiStyle = explicitTarget.apiStyle
      ?? (typeof explicitTarget.waitForToolsUntil === 'function' ? 'toolManager' : 'custom');
    return { supported: true, apiStyle, target: explicitTarget };
  }

  if (typeof globalThis === 'undefined') {
    return { supported: false, apiStyle: null, target: null };
  }

  const win = globalThis.window;
  if (win && win.toolManager && typeof win.toolManager.registerTool === 'function') {
    return { supported: true, apiStyle: 'toolManager', target: win.toolManager };
  }

  const doc = globalThis.document;
  if (doc && doc.modelContext && typeof doc.modelContext.registerTool === 'function') {
    return { supported: true, apiStyle: 'documentModelContext', target: doc.modelContext };
  }

  const nav = globalThis.navigator;
  if (nav && nav.modelContext && typeof nav.modelContext.registerTool === 'function') {
    return { supported: true, apiStyle: 'navigatorModelContext', target: nav.modelContext };
  }

  return { supported: false, apiStyle: null, target: null };
}

export function isWebMCPSupported(explicitTarget = undefined) {
  return detectWebMCPSurface(explicitTarget).supported;
}

function toSurfaceDescriptor(tool, apiStyle) {
  const annotations = {
    readOnlyHint: Boolean(tool.annotations?.readOnlyHint),
    untrustedContentHint: Boolean(tool.annotations?.untrustedContentHint),
    consequentialHint: Boolean(tool.annotations?.consequentialHint),
  };

  if (apiStyle === 'toolManager') {
    return {
      name: tool.name,
      naturalLanguageProperties: {
        title: tool.title ?? tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
        ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
        annotations,
      },
      execute: tool.execute,
    };
  }

  return {
    name: tool.name,
    title: tool.title ?? tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
    annotations,
    execute: tool.execute,
  };
}

export function registerToolsOnSurface(tools, { target = undefined, signal = undefined, exposedTo = undefined } = {}) {
  const surface = detectWebMCPSurface(target);
  if (!surface.supported || !surface.target) {
    return { supported: false, apiStyle: null, registeredNames: [], pending: Promise.resolve(), dispose() {} };
  }

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const registeredNames = [];
  const registrationPromises = [];
  let disposed = false;

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    if (signal) signal.removeEventListener('abort', onExternalAbort);
    if (!controller.signal.aborted) controller.abort();
    if (typeof surface.target.unregisterTool === 'function') {
      for (const name of [...registeredNames].reverse()) {
        try {
          surface.target.unregisterTool(name);
        } catch {
          // Best-effort cleanup on legacy surfaces
        }
      }
    }
    registeredNames.length = 0;
  };

  try {
    const regOptions = { signal: controller.signal, ...(exposedTo !== undefined ? { exposedTo } : {}) };
    for (const tool of tools) {
      validateToolName(tool.name);
      const descriptor = toSurfaceDescriptor(tool, surface.apiStyle);
      const maybePromise = surface.target.registerTool(descriptor, regOptions);
      registeredNames.push(tool.name);
      if (maybePromise && typeof maybePromise.then === 'function') registrationPromises.push(maybePromise);
    }
  } catch (error) {
    cleanup();
    throw error;
  }

  const pending = registrationPromises.length > 0
    ? Promise.all(registrationPromises).then(() => undefined, (error) => { cleanup(); throw error; })
    : Promise.resolve();

  return { supported: true, apiStyle: surface.apiStyle, registeredNames: [...registeredNames], pending, dispose: cleanup };
}
