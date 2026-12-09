# BPMN engine interchange

Run `bash compat/engine-interchange/check.sh` with Java 17+, Maven and the repository dependencies. The [engine assertions](src/main/java/) and [reimport checks](check-reimport.mjs) cover the exported fixtures.

To exercise the exact Workbench exports locally, run these commands from the repository root with Playwright Chromium installed. Verify uses the same environment variables to pass the downloads between steps.

```sh
npm run build:bindings
timer_exports="$(mktemp -d)"
export BOUNDARY_TIMER_BROWSER_XML="$timer_exports/boundary-timer.bpmn"
export BOUNDARY_TIMER_UPDATED_BROWSER_XML="$timer_exports/boundary-timer-updated.bpmn"
npx playwright test compat/boundary-timer.spec.mjs
bash compat/engine-interchange/check.sh
```

The Camunda-specific history retention attributes are part of the fixtures.
This checks the pinned engines, these five processes and the shared Boolean expression `${approved}`.
The notification test addresses an engine instance or execution directly; it does not verify external message routing, retry handling, or resuming after a restart.
Camunda 8, hosted deployments, other engine-specific tasks and expressions, and diagram appearance after engine reimport remain unverified.

[Camunda ProcessEngineConfiguration](https://docs.camunda.org/javadoc/camunda-bpm-platform/7.24/org/camunda/bpm/engine/ProcessEngineConfiguration.html)

[Flowable process engine API](https://www.flowable.com/open-source/docs/bpmn/ch04-API/)
