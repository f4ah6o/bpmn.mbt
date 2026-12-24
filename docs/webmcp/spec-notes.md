# WebMCP Specification Alignment Notes

- **Specification verification date**: 2026-12-24
- **Primary references**:
  - W3C Web Machine Learning Community Group Draft (2026-12-22): `https://webmachinelearning.github.io/webmcp/`
  - Chrome for Developers WebMCP Updates (Chrome 147–160 Origin Trial): `https://developer.chrome.com/docs/ai/webmcp/updates`
  - Chrome for Developers Agentic JavaScript Tools Guide: `https://developer.chrome.com/docs/modern-web-guidance/guides/webmcp/agentic-javascript-tools`

## Browser Surface Detection Priority

Because WebMCP is actively evolving across W3C drafts and Chrome Origin Trials, `detectWebMCPSurface()` checks surfaces in priority order without installing any global polyfill:

1. Explicit injected `target` option (for testing or custom host bridges)
2. `window.toolManager` (W3C WebML CG Draft: `registerTool({ name, naturalLanguageProperties: { title, description, inputSchema, outputSchema, annotations }, execute }, { signal, exposedTo })`)
3. `document.modelContext` (Chrome Origin Trial surface: `registerTool({ name, title, description, inputSchema, annotations, execute }, { signal })`)
4. `navigator.modelContext` (earlier Chrome prototype surface with `registerTool` / `unregisterTool`)

## Lifecycle, Cancellation & Error Semantics

- **Explicit opt-in & cleanup**: Importing `@f12o/bpmn/webmcp` has zero side effects. Registration is explicit (`registerWebMCP`) and teardown (`dispose()`) aborts the internal `AbortController` (or calls `unregisterTool` on legacy surfaces).
- **Atomic registration rollback**: If registering any tool throws partway through, all previously registered tools in that batch are immediately unregistered.
- **Cancellation**: Editing tools honor `AbortSignal` passed via the execution context and throw `AbortError` when cancelled.
- **Structured errors**: Domain/validation/concurrency errors return structured JSON objects (`{ ok: false, tool, error }`) rather than throwing unhandled exceptions, matching Chrome WebMCP guidance.

## Verification Scope & Limitations

- **Verified**:
  - Node.js unit/integration tests (`compat/webmcp.test.mjs`) covering JS, Wasm-GC, and Node CLI parity, mock `window.toolManager` and legacy `navigator.modelContext` registration, rollback, atomicity, Undo/Redo, layout/DI preservation, and custom palette `extensionElements` round-trip.
  - Isolated `npm pack` install and strict TypeScript consumer typecheck (`scripts/check-npm-install.sh`).
  - Playwright browser E2E suite (`compat/webmcp.spec.mjs`) covering Workbench WebMCP panel, direct runner, live SVG/revision sync, Viewer read-only lock, and mock `window.toolManager` registration (executed in GitHub Actions CI).
- **Not verified in this repository's automated CI**:
  - Live native Chrome WebMCP Origin Trial runtime with an external AI agent client (not available in standard headless CI runners).
