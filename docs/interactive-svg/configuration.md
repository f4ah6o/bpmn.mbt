# Configuration Reference

## SvgOptions (JSON / JS / MoonBit / CLI)

| Option (JSON / JS) | CLI Flag | Default | Description |
| --- | --- | --- | --- |
| `mode` | `--animation static\|autoplay\|interactive` | `"static"` | Output mode (`static`, `autoplay`, `interactive`) |
| `animation.kind` | `--kind <kind>` | `"expand-collapse"` | `expand-collapse`, `process-playback`, `path-highlight`, `diff`, `semantic-zoom`, `guided-tour` |
| `animation.durationMs` | `--duration <ms>` | `600` | Transition duration in milliseconds |
| `animation.speed` | `--speed <factor>` | `1.0` | Playback speed multiplier |
| `animation.repeat` | `--repeat` / `--no-repeat` | `true` | Loop autoplay animation |
| `animation.reducedMotion` | `--reduced-motion` | `false` | Force reduced-motion static styling |
| `expandDepth` | `--expand-depth <n>` / `--collapse-all` | `null` | Initial SubProcess expansion depth |
| `viewState.expandedSubprocesses` | `--expand <id>` | `[]` | SubProcess IDs initially expanded |
| `viewState.collapsedLanes` | `--collapse-lane <id>` | `[]` | Lane IDs initially collapsed |
| `viewState.collapsedPools` | `--collapse-pool <id>` | `[]` | Pool IDs initially collapsed |
| `viewState.focusedLanes` | `--focus-lane <id>` | `[]` | Lanes to emphasize in Role Focus |
| `viewState.focusedElements` | `--focus-element <id>` | `[]` | Elements to emphasize |
| `dimOthers` | `--dim-others` | `false` | Dim non-focused lanes/elements |
| `collapseOthers` | `--collapse-others` | `false` | Collapse non-focused lanes |
| `semanticZoom` | `--semantic-zoom` | `false` | Enable L0–L4 Semantic Zoom tiers |
| `allowExternalLinks` | `--no-links` | `true` | Emit validated `<a href>` links (blocks `javascript:`, `data:`, `vbscript:`, `file:`) |
| `maxPlaybackSteps` | `--playback` | `64` | Upper bound on simulated playback steps (prevents infinite loops) |
| `scenario` | `--scenario <file.json>` | `{}` | Gateway branch choices for conditional path highlighting |
| `metadata` | `--metadata <file.json>` | `{}` | Business manual entries (`summary`, `owner`, `sla`, `steps`, `links`) |
| `tour` | `--tour <file.json>` | `[]` | Ordered guided-tour steps |
