#!/usr/bin/env bash
set -euo pipefail
version=1.0.0-rc1%2B3c0520448
distribution=https://cli.moonbitlang.com
destination="${RUNNER_TEMP:?}/moonbit"
mkdir -p "$destination"
cd "$destination"
curl --fail --silent --show-error --location "$distribution/binaries/$version/moonbit-linux-x86_64.tar.gz" -o tools.tgz
curl --fail --silent --show-error --location "$distribution/cores/core-$version.tar.gz" -o core.tgz
sha256sum --check <<'SUMS'
113527a9037fe12e463e6ac1e7698116bf703730243096328e4ac7e2774307c0  tools.tgz
a3f7d82f1195e28ad9aad7b9b8b4cbca490cbf8146b306a376ea3beba4173751  core.tgz
SUMS
tar xf tools.tgz
tar xf core.tgz -C lib
chmod +x bin/* bin/internal/tcc
export MOON_HOME="$destination"
export PATH="$destination/bin:$PATH"
moon -C lib/core bundle --warn-list -a --all
moonc -v | grep -F '1.0.0-rc1+3c0520448'
echo "$destination/bin" >> "$GITHUB_PATH"
echo "MOON_HOME=$destination" >> "$GITHUB_ENV"
