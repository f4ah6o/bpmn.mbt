#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
fixture=compat/engine-interchange
result=$(mktemp -d)
trap 'rm -rf "$result"' EXIT
npm run build:bindings
npm run build:cli
dist/bin/bpmn normalize --interoperable "$fixture/fixture.bpmn" > "$result/exported.bpmn"
dist/bin/bpmn normalize --interoperable "$fixture/approval-xor.bpmn" > "$result/exported-approval.bpmn"
dist/bin/bpmn normalize --interoperable "$fixture/message-catch.bpmn" > "$result/exported-message.bpmn"
mvn -B -q -f "$fixture/pom.xml" compile dependency:build-classpath -Dmdep.outputFile="$result/classpath"
java -cp "$fixture/target/classes:$(cat "$result/classpath")" Interchange "$result"
node "$fixture/check-reimport.mjs" "$result"
