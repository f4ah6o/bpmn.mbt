# Interactive & Animated SVG Architecture

`bpmn.mbt` separates BPMN 2.0 semantic/DI storage from interactive SVG presentation via a four-stage Pure MoonBit pipeline:

1. **Scene Graph (`svg_scene.mbt`)**:
   - Projects a parsed `Document` and a non-destructive `SvgViewState` into a `SceneGraph` (`SceneNode`, `SceneEdge`, `SvgElementMeta`, `TourStep`).
   - Source BPMN XML and `BPMNDiagram` / `BPMNEdge` / `BPMNShape` DI coordinates are never mutated.
   - Multi-diagram and repeated-DI elements retain `data-di-key` and root-scoped instance IDs (`instance_id`) so multiple SVGs on the same HTML page never collide.
   - Collapsing a SubProcess, Pool, or Lane computes display-only proxy anchors and count badges without altering semantic membership or Black Box Pool distinction.

2. **Animation & Transition Planner (`svg_animation.mbt`)**:
   - `plan_transition(before, after, options)` produces deterministic `TransitionPlan` tracks (`Move`, `FadeIn`, `FadeOut`, `Resize`, `MorphPath`, `Highlight`, `TokenMove`).
   - `normalize_polyline` resamples SVG polylines by arc length to a shared point count so edge transitions never flicker or jump.
   - `build_playback_trace` reuses `bpmn.mbt`'s existing `Simulator` with a loop cap (`max_playback_steps`) and default-flow fallback for conditional gateways; it never evaluates arbitrary script expressions via `eval`.
   - `build_diff_animation` reuses `@diff.diff_detailed` to classify `Added`, `Removed`, `Modified`, and `Unchanged` elements for Before ↔ After transitions.

3. **Zero-Dependency Embedded SVG Runtime (`svg_runtime.mbt`)**:
   - Self-contained pure SVG DOM runtime (~11 KB) embedded only in `Interactive` mode.
   - Uses zero external scripts, zero `eval` / `new Function`, zero `innerHTML`, and zero `<foreignObject>`.
   - All DOM queries are strictly scoped to the owning `<svg data-bpmn-instance="...">` root element.
   - Renders the Business Manual panel using native SVG `<g>`, `<rect>`, `<text>`, and `<tspan>` elements with Japanese-aware line wrapping and pagination.

4. **SVG Serializer (`svg_serializer.mbt`)**:
   - `Static` mode delegates directly to `@render.render_svg` to preserve 100% backward compatibility.
   - `Autoplay` mode emits pure CSS `@keyframes` and SMIL `<animateMotion><mpath>` with **zero `<script>` tags** and **zero `on*` event attributes**, respecting `@media (prefers-reduced-motion: reduce)`.
   - `Interactive` mode embeds the scoped scene JSON and runtime with graceful no-JS and `<img>` static fallback.
