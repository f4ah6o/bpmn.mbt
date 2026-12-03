#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
fixture=compat/engine-interchange
result=$(mktemp -d)
trap 'rm -rf "$result"' EXIT
npm run build:bindings
npm run build:cli
dist/bin/bpmn normalize --interoperable "$fixture/fixture.bpmn" > "$result/non-executable.bpmn"
node "$fixture/export-executable.mjs" "$result/non-executable.bpmn" > "$result/exported.bpmn"
dist/bin/bpmn normalize --interoperable "$fixture/approval-xor.bpmn" > "$result/exported-approval.bpmn"
node "$fixture/export-approval.mjs" > "$result/exported-authored-approval.bpmn"
if [[ -n ${BOUNDARY_TIMER_BROWSER_XML:-} || -n ${BOUNDARY_TIMER_UPDATED_BROWSER_XML:-} ]]; then
  : "${BOUNDARY_TIMER_BROWSER_XML:?Set the path to the original browser download}"
  : "${BOUNDARY_TIMER_UPDATED_BROWSER_XML:?Set the path to the updated browser download}"
  cp -- "$BOUNDARY_TIMER_BROWSER_XML" "$result/exported-boundary-timer.bpmn"
  cp -- "$BOUNDARY_TIMER_UPDATED_BROWSER_XML" "$result/exported-boundary-timer-updated.bpmn"
  echo "Boundary timer source: Workbench Playwright downloads"
else
  node "$fixture/export-boundary-timer.mjs" > "$result/exported-boundary-timer.bpmn"
  node "$fixture/export-boundary-timer.mjs" --updated > "$result/exported-boundary-timer-updated.bpmn"
  echo "Boundary timer source: JS editor"
fi
mvn -B -q -f "$fixture/pom.xml" compile dependency:build-classpath -Dmdep.outputFile="$result/classpath"
node "$fixture/export-message.mjs" | tee "$result/exported-message.bpmn" \
  | java -cp "$fixture/target/classes:$(cat "$result/classpath")" Interchange "$result"
node "$fixture/check-reimport.mjs" "$result"
