# BPMN engine interchange

Run `bash compat/engine-interchange/check.sh` with the repository dependencies, Java 17 or later, and Maven available.
The Ubuntu Verify job runs the same command on pull requests and pushes to main.

The Native CLI runs `normalize --interoperable` on two local fixtures with qualified sequence-flow references.
The exact exported bytes of each fixture are deployed to Camunda Platform 7.24.0 and Flowable 7.2.0 using embedded H2 databases.

- The straight-line process must reach only the Review user task and finish when it is completed.
- The exclusive gateway must reach only Approve for the Boolean variable `approved=true` and only the default Rework task for `approved=false`. Both instances must finish when their respective tasks are completed.

The engines serialize their parsed models; local reimport checks element kinds, sequence-flow endpoints, the gateway's default-flow reference, and the condition body.

The Camunda-specific history retention attributes are part of the fixtures.
This checks the pinned engines, these two processes and the shared Boolean expression `${approved}`.
Camunda 8, hosted deployments, other engine-specific tasks and expressions, and diagram appearance after engine reimport remain unverified.

[Camunda ProcessEngineConfiguration](https://docs.camunda.org/javadoc/camunda-bpm-platform/7.24/org/camunda/bpm/engine/ProcessEngineConfiguration.html)

[Flowable process engine API](https://www.flowable.com/open-source/docs/bpmn/ch04-API/)
