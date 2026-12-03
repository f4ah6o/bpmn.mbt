# BPMN engine interchange

Run `bash compat/engine-interchange/check.sh` with the repository dependencies, Java 17 or later, and Maven available.

The check normalizes the local qualified sequence-flow references with the Native CLI.
It deploys that export to Camunda Platform 7.24.0 and Flowable 7.2.0 using embedded H2 databases.
Each engine starts the process, reaches the user task, completes it, and writes its parsed BPMN model.
Local reimport checks flow element kinds and sequence-flow endpoints.

The Camunda-specific history retention attribute is part of the fixture.
The result covers the pinned versions and this executable sequence.
Camunda 8, hosted deployments, engine-specific tasks and expressions, and diagram appearance after engine reimport remain unverified.

[Camunda ProcessEngineConfiguration](https://docs.camunda.org/javadoc/camunda-bpm-platform/7.24/org/camunda/bpm/engine/ProcessEngineConfiguration.html)

[Flowable process engine API](https://www.flowable.com/open-source/docs/bpmn/ch04-API/)
