# Browser & Embedding Compatibility Matrix

> Verified results reflect automated Playwright (Chromium) and Pure MoonBit tests run in this repository. Other browsers/host environments are listed with their specification expectations and marked accordingly.

| Embedding Context | Static SVG | Autoplay SVG (CSS/SMIL, No JS) | Interactive SVG (Embedded Runtime) | Status |
| --- | --- | --- | --- | --- |
| Standalone `.svg` in browser tab | Full | Full (animation + reduced-motion) | Full (click, zoom, manual, playback) | Verified (Chromium) |
| Inline `<svg>` in HTML | Full | Full | Full (root-scoped, multi-SVG isolated) | Verified (Chromium) |
| `<object type="image/svg+xml">` | Full | Full | Full | Verified (Chromium / Pages Gallery) |
| `<img src="...svg">` | Full | Visual + CSS/SMIL animation | Static visual fallback (browser blocks `<script>` in `<img>`) | Verified (Chromium) |
| GitHub README (`![alt](docs/assets/*.svg)`) | Full | Visual + CSS/SMIL animation (zero `<script>`, zero `on*`) | Not clickable inside GitHub `<img>`; link to GitHub Pages Gallery for interactive mode | Spec expectation (GitHub sanitizes scripts in `<img>`) |
| Browser with JavaScript disabled | Full | Full | Graceful static fallback (readable diagram, no errors) | Verified (Chromium) |
| `prefers-reduced-motion: reduce` | Full | Animations suppressed cleanly | Animations suppressed cleanly | Verified (Chromium) |
| Firefox / Safari / Edge | Full | CSS/SMIL supported per SVG 2 / CSS Animations spec | Pure SVG DOM (no `<foreignObject>`, no external deps) | Spec expectation (not executed in local VM) |
