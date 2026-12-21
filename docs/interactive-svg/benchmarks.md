# Performance Benchmarks

Benchmarks are implemented in Pure MoonBit (`bench/svg/main.mbt`) and executed with:

```sh
moon build bench/svg --target native --release
_build/native/release/build/bench/svg/svg.exe
```

## Measured Output Sizes (Native Release)

Measured on Linux x86_64 with `moon 0.1.20261207` across synthetic BPMN models of 23 to 1,003 elements (all 4 sizes × 3 modes = 12 full parse + layout + scene + SVG renders completed in **0.328s total** wall time):

| Tier | Elements | Static SVG (B) | Autoplay SVG (B) | Interactive SVG (B) | Scene Nodes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Small | 23 | 8,862 | 13,341 | 56,563 | 12 |
| Medium | 103 | 36,302 | 45,901 | 168,323 | 52 |
| Large | 503 | 175,034 | 211,108 | 651,056 | 252 |
| ExtraLarge | 1,003 | 348,784 | 418,358 | 1,154,556 | 502 |

## README Autoplay Asset Sizes

| Asset | Raw Size | Gzip Size | `<script>` Tags |
| --- | ---: | ---: | ---: |
| `docs/assets/bpmn-showcase.svg` | 34,894 B | 5,956 B | 0 |
| `docs/assets/subprocess.svg` | 33,025 B | 5,676 B | 0 |
| `docs/assets/playback.svg` | 34,839 B | 5,880 B | 0 |
| `docs/assets/diff.svg` | 9,181 B | 2,289 B | 0 |
| `docs/assets/lanes.svg` | 35,879 B | 6,037 B | 0 |
