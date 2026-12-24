# WebMCP Integration Architecture

`bpmn.mbt` exposes BPMN 2.0 creation, editing, validation, analysis, layout, diffing, and export to WebMCP-compatible browser AI agents without introducing a separate BPMN editing engine, external server, or LLM client.

## Layered Dependency Graph

```mermaid
flowchart TD
    A[WebMCP Agent] --> W[WebMCP Adapter<br/>@f12o/bpmn/webmcp]
    B[Node CLI<br/>bpmn] --> C[Shared Operations<br/>@f12o/bpmn/operations]
    W --> C
    D[Browser Workbench<br/>site/] --> W
    D --> C
    E[Host Application] --> W
    E --> C
    C --> F[Editor & Document API<br/>JS ESM / Wasm-GC]
    F --> G[Pure MoonBit Core]
    G --> H[BPMN 2.0 XML .bpmn]
    G --> I[Layout & SVG]
```

## Design Invariants

1. **Single Source of Truth**: BPMN 2.0 XML (`.bpmn`) is always the canonical representation.
2. **Pure MoonBit Core**: Native CLI (`cmd/main.mbt`) remains 100% MoonBit with zero Node.js dependencies.
3. **Single npm Package**: `@f12o/bpmn` adds subpath exports `@f12o/bpmn/webmcp` and `@f12o/bpmn/operations` without breaking existing imports (`@f12o/bpmn`, `@f12o/bpmn/wasm`, `@f12o/bpmn/catalog`, etc.).
4. **Browser-Safe Shared Layer (`shared/`)**: Operation schema, validation, execution, revision hashing (pure-JS SHA-256), structured diagnostics, inspect, diff summary, analyze, and atomic transactions contain zero `node:*`, `process`, or `Buffer` dependencies.
5. **CLI & WebMCP Parity**: Both `bpmn apply` and `bpmn_apply` normalize both `[...]` and `{ "operations": [...] }` payloads and execute identical operation sequences across JS and Wasm-GC engines.
6. **Atomic Single-Step Undo/Redo**: `Editor::commit_document` in MoonBit Core (`editor.mbt`) commits a staged, validated, optionally laid-out document onto the live `Editor` as a single undo stack entry while preserving the `Editor` handle.
7. **Progressive Enhancement**: In browsers without a native WebMCP surface, `isWebMCPSupported()` returns `false`, `registerWebMCP()` degrades cleanly without global polyfills, and all existing editor/workbench features continue to work.
