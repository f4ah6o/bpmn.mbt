#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
moon build bindings --target js --release
moon build bindings --target wasm-gc --release
mkdir -p dist/bindings
cp _build/js/release/build/bindings/bindings.js dist/bindings/core.mjs
cp _build/wasm-gc/release/build/bindings/bindings.wasm dist/bindings/core.wasm
cp bindings/*.{mjs,mts} dist/bindings/
node scripts/build-xsd.mjs
