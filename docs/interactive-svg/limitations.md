# Known Limitations & Security Boundaries

- **GitHub README Interactivity**: GitHub renders Markdown images via `<img>` and strips `<script>` tags. Use `Autoplay` SVGs (`docs/assets/*.svg`) inside README files and link to the GitHub Pages Gallery or standalone `.svg` files for clickable `Interactive` SVGs.
- **No `<foreignObject>`**: Business Manual panels are rendered purely with native SVG `<g>`, `<rect>`, `<text>`, and `<tspan>` elements so SVGs remain portable across viewers and headless renderers. Complex HTML formatting inside manual entries is intentionally not supported.
- **No Arbitrary Expression Execution**: Conditional gateway playback uses explicit `scenario` JSON choices or default outgoing flows and never calls `eval` or `new Function` on BPMN condition expressions.
- **URL Scheme Allowlist**: External links only allow `https:`, `http:`, `mailto:`, and relative `#`/path URLs. `javascript:`, `data:`, `vbscript:`, and `file:` URLs are stripped during scene construction.
- **Loop Bound**: Process playback caps execution at `max_playback_steps` (default `64`) to guarantee termination on cyclic BPMN graphs.
- **Scale Guidance**: Diagrams above ~1,000 elements remain fast to generate natively, but interactive browser DOM manipulation performs best when combined with Semantic Zoom (`--semantic-zoom`) and initial lane/subprocess collapse (`--collapse-all`).
