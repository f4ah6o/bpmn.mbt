#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
CLI="$DIR/../../dist/cli/bpmn.mjs"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

cp "$DIR/initial.bpmn" "$TMP/work.bpmn"

node "$CLI" apply "$TMP/work.bpmn" \
  --ops "$DIR/create-operations.json" \
  --layout --direction LR > "$TMP/create-result.json"

cp "$TMP/work.bpmn" "$TMP/created.bpmn"

node "$CLI" apply "$TMP/work.bpmn" \
  --ops "$DIR/insert-pdf-archive-operations.json" \
  --layout --direction LR > "$TMP/update-result.json"

node "$CLI" diff "$TMP/created.bpmn" "$TMP/work.bpmn" --summary
