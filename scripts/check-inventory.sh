#!/usr/bin/env bash
set -euo pipefail
directory=$(mktemp -d)
trap 'rm -rf "$directory"' EXIT
while read -r name url rev; do
  dest="$directory/${name##*/}"
  mkdir -p "$dest"
  curl -fsSL "${url/github.com/codeload.github.com}/tar.gz/$rev" | tar xz --strip-components=1 -C "$dest"
done < <(node -e "for(const r of require('./upstream/revisions.json')) console.log(r.package,r.url,r.sha)")
node scripts/inventory.mjs "$directory" > "$directory/result"
diff -u compat/results/upstream-inventory.jsonl "$directory/result"
node scripts/check-xml-differences.mjs
