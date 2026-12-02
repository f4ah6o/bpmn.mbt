# Verification

```sh
npm ci
npx playwright install chromium
npm test
```

| Phase | Checks |
| --- | --- |
| 0 · XML and metamodel | Core tests on Native, JS and Wasm GC. Bidirectional reparse with bpmn-moddle, typed accessors, vendor and per-document descriptors, QName and ID edits, mixed content, unresolved references and located XML errors. |
| 1 · Headless toolkit | Pinned lint preset comparison by rule, ID, severity and message. Native CLI status and diagnostic checks. Layout structure, lane and subprocess containment, orthogonal waypoints and identical serialization on all three targets. |
| 2 · Viewer and diff | Standalone SVG structure, deterministic SVG on JS and Wasm GC, semantic and geometry comparisons with bpmn-js-differ, browser import, fit, zoom, pan, downloads and representative screenshots. |
| 3 · Modeler core | Invalid-edit rollback, dependent edge deletion, edit/reparse, movement, exact undo and redo, and preservation of unrelated authored diagrams. |
| 4 · Modeler site | Playwright import and recovery, selection, focus, keyboard rename and history, drag, connection creation, exports, and mobile overflow. Run `scripts/check-site.sh` while the dev server listens on port 4173 for vlmkit integrity, copy, scroll, handler, interaction, focus, and breakpoint gates. |
| 5 · Extensions | Template schema fixtures, extension preservation and exact undo, lint panel, step/reset, exclusive and parallel paths, expanded subprocess and manual catch. The upstream browser harness compares flow traces with its watermark visible. |

## Oracle coverage

- `intake.bpmn` compares model structure, references, lint, and auto-layout shape and edge coverage. It also compares exclusive-choice traces against the upstream simulator.
- `collaboration.bpmn` and `parallel.bpmn` verify pools, lanes, bounds, expanded subprocess contents, message flows, annotations, and waypoints. The upstream layout oracle covers a narrower notation subset. The tests report those gaps at fixture level.
- `extensions.bpmn` uses the Camunda and Zeebe upstream registries separately because they collide when combined in the pinned upstream moddle implementation. The local registry keys properties by namespace. The local fixture also checks mixed content and unresolved references that upstream XML writing may lose.
- `dtd.bpmn` verifies the local DTD prohibition. Upstream XML parsing has a different DTD policy.
- `lint.bpmn` and an authored-DI variant of the intake fixture exercise findings from the two rule presets. The differential suite compares the emitted reports, including the rule versions' defaults for unnamed links and executable processes.
- The simulation suite compares ordered sequence-flow traces for exclusive choice and shared prefix, suffix, and branch coverage for parallel execution. Branch scheduling can differ.

Playwright writes screenshots to `test-results/`. The comparison harness is available through the development server.

## Benchmarks

Run `npm run build` then `npm run benchmark`. The script uses the same four fixtures on JS, Wasm GC, and the native CLI. Durations include binding marshaling or process startup, input reading, and stdout capture for the CLI.

Recorded on 2026-12-02 with Node v26.14.0 on Linux x64. Each cell is median / p95 in milliseconds over 30 samples after warm-up.

| Target | Parse | Layout | Render |
| --- | ---: | ---: | ---: |
| JS | 0.754 / 1.113 | 2.294 / 4.372 | 1.491 / 2.322 |
| Wasm GC | 0.501 / 0.922 | 1.244 / 1.899 | 0.838 / 1.391 |
| Native CLI | 4.627 / 5.671 | 4.771 / 6.802 | 6.026 / 12.345 |
