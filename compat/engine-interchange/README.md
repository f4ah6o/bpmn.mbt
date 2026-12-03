# BPMN engine interchange

Run `bash compat/engine-interchange/check.sh` with the repository dependencies, Java 17 or later, and Maven available.
The Ubuntu Verify job runs the same command on pull requests and pushes to main.

The Native CLI runs `normalize --interoperable` on the straight-line and exclusive-gateway fixtures with qualified sequence-flow references.
The straight-line fixture starts with `isExecutable="false"`. The JS editor sets it to `true` through the same property command as the Modeler. The test checks that only the Boolean attribute changes in the BPMN and interoperable downloads, and that the interoperable draft matches the Native CLI output.
For the message fixture, the built JS editor binds a new `review-pending` Message to a blank catch, saves and reopens the editor XML, and rebinds the catch to the predeclared `review-ready` Message by ID while preserving the pending declaration.
The JS editor also sets the default flow on a separate approval draft with no prior default. The draft places the new default candidate before the conditioned flow so execution tests exercise the default designation.
The editor exports its final state with `stringifyInteroperable`, as the Workbench does. The harness deploys the exact export bytes to Camunda Platform 7.24.0 and Flowable 7.2.0 using embedded H2 databases. For the boundary timer, Verify uses both Workbench Playwright downloads, one created at 15 minutes and one reopened and updated to 30 minutes. A standalone engine run uses the same draft and JS editor commands when neither browser artifact is supplied.

- The straight-line process must reach only the Review user task and finish when it is completed.
- The exclusive gateway must reach only Approve for the Boolean variable `approved=true` and only the default Rework task for `approved=false`. Both instances must finish when their respective tasks are completed.
- The editor-authored gateway must reach only Approve for `approved=true` and only Escalate for `approved=false`. Both tasks must lead to completion.
- Two simultaneous cases must wait at the intermediate message catch with no active user task. The first case must reject both `review-pending` and an unrelated message while both cases stay waiting. A targeted `review-ready` must release only the addressed case. The first case must reject a duplicate while the second remains waiting. After the second targeted message, both cases must finish when their tasks are completed.

- The interrupting boundary timer creates one job due exactly 15 or 30 minutes after a fixed start, depending on the export, and leaves only Review active. Explicit job execution cancels Review, activates exactly one Escalate, and reaches TimeoutEnd after Escalate is completed. In a separate instance, completing Review reaches NormalEnd, cancels the timer, and creates no Escalate. Both job executors are disabled so the test can advance the clocks directly.

To exercise the exact Workbench exports locally, run these commands from the repository root with Playwright Chromium installed. Verify uses the same environment variables to pass the downloads between steps.

```sh
npm run build:bindings
timer_exports="$(mktemp -d)"
export BOUNDARY_TIMER_BROWSER_XML="$timer_exports/boundary-timer.bpmn"
export BOUNDARY_TIMER_UPDATED_BROWSER_XML="$timer_exports/boundary-timer-updated.bpmn"
npx playwright test compat/boundary-timer.spec.mjs
bash compat/engine-interchange/check.sh
```

Use Maven's offline flag when the dependencies are already cached.

The engines serialize their parsed models of the straight-line, gateway and message processes; local reimport checks element kinds, sequence-flow endpoints, the gateway's default-flow reference, the condition body, and whether the catch event's message reference resolves to the expected name. Flowable may write a different message ID, so the reimport checks linkage and name, not ID equality.

The Camunda-specific history retention attributes are part of the fixtures.
This checks the pinned engines, these five processes and the shared Boolean expression `${approved}`.
The notification test addresses an engine instance or execution directly; it does not verify external message routing, retry handling, or resuming after a restart.
Camunda 8, hosted deployments, other engine-specific tasks and expressions, and diagram appearance after engine reimport remain unverified.

[Camunda ProcessEngineConfiguration](https://docs.camunda.org/javadoc/camunda-bpm-platform/7.24/org/camunda/bpm/engine/ProcessEngineConfiguration.html)

[Flowable process engine API](https://www.flowable.com/open-source/docs/bpmn/ch04-API/)
