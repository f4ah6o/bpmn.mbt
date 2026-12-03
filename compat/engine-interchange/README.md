# BPMN engine interchange

Run `bash compat/engine-interchange/check.sh` with the repository dependencies, Java 17 or later, and Maven available.
The Ubuntu Verify job runs the same command on pull requests and pushes to main.

The Native CLI runs `normalize --interoperable` on three local fixtures with qualified sequence-flow references.
The exact exported bytes of each fixture are deployed to Camunda Platform 7.24.0 and Flowable 7.2.0 using embedded H2 databases.

- The straight-line process must reach only the Review user task and finish when it is completed.
- The exclusive gateway must reach only Approve for the Boolean variable `approved=true` and only the default Rework task for `approved=false`. Both instances must finish when their respective tasks are completed.
- Two simultaneous cases must wait at the intermediate message catch with no active user task. Sending `review-ready` to one case must create its review task only. A wrong message name and a duplicate addressed to the first case must not release the other case or create another task. After the second targeted message, both cases must finish when their tasks are completed.

The engines serialize their parsed models; local reimport checks element kinds, sequence-flow endpoints, the gateway's default-flow reference, the condition body, and whether the catch event's message reference resolves to the expected name. Flowable may write a different message ID, so the reimport checks linkage and name, not ID equality.

The Camunda-specific history retention attributes are part of the fixtures.
This checks the pinned engines, these three processes and the shared Boolean expression `${approved}`.
The notification test addresses an engine instance or execution directly; it does not verify external message routing, retry handling, or resuming after a restart.
Camunda 8, hosted deployments, other engine-specific tasks and expressions, and diagram appearance after engine reimport remain unverified.

[Camunda ProcessEngineConfiguration](https://docs.camunda.org/javadoc/camunda-bpm-platform/7.24/org/camunda/bpm/engine/ProcessEngineConfiguration.html)

[Flowable process engine API](https://www.flowable.com/open-source/docs/bpmn/ch04-API/)
