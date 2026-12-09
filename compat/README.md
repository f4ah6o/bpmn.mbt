# Verification

Run `npm ci`, `npx playwright install chromium`, then `npm test`.
The [Verify workflow](../.github/workflows/verify.yml) also runs the [engine interchange checks](engine-interchange/README.md), upstream inventory and site checks.

- [Functional coverage](functional-coverage.md) links each capability to a pinned reference, local implementation, tests and open questions.
- [Inventory](results/upstream-inventory.jsonl) and [classified XML differences](xml-differences.json) distinguish parser acceptance from schema validity and preservation of authored data. Reproduce with `npm run test:inventory` after building.
- [Baseline](results/scale-before.jsonl), [current scale measurements](results/scale.jsonl) and [browser measurements](results/browser-scale.jsonl) are single cold observations. Run `npm run benchmark:scale` and `node scripts/browser-benchmark.mjs` after building. For per-fixture layout timings run `node scripts/inventory.mjs DIRECTORY --measure-layout` with the extracted pinned sources.

## Local Viewer snapshots

For an intentional rendering change, run **Verify** with `update-viewer-snapshots=true`. Review the five images in the `verification-results/viewer-baselines` artifact before copying them to `compat/viewer-snapshots.spec.mjs-snapshots/`. The regular PR workflow checks the reviewed baselines.
