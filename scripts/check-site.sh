#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
url="${1:-http://127.0.0.1:4173/}"
npx vlmkit check integrity "$url" --fail-on-suspect
npx vlmkit check copy "$url" --manifest compat/copy.txt
npx vlmkit scan scroll "$url"
npx vlmkit scan handlers "$url"
npx vlmkit check interactions "$url"
npx vlmkit check a11y focus "$url"
npx vlmkit check breakpoints "$url" --sweep --fail-on-suspect
