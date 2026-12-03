import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Date;
import java.util.List;

import org.camunda.bpm.engine.impl.util.ClockUtil;
import org.flowable.engine.impl.cfg.ProcessEngineConfigurationImpl;

final class BoundaryTimerInterchange {
  private static final String PROCESS = "BoundaryTimerProcess";

  private static final Instant STARTED_AT = Instant.parse("2026-04-08T01:03:04Z");

  static void camunda(org.camunda.bpm.engine.ProcessEngine engine, int minutes) {
    var dueAt = STARTED_AT.plus(minutes, ChronoUnit.MINUTES);
    var runtime = engine.getRuntimeService();
    var tasks = engine.getTaskService();
    var management = engine.getManagementService();
    try {
      for (boolean timeout : List.of(true, false)) {
        ClockUtil.setCurrentTime(Date.from(STARTED_AT));
        var id = runtime.startProcessInstanceByKey(PROCESS).getId();
        var active = tasks.createTaskQuery().processInstanceId(id).list();
        var jobs = management.createJobQuery().processInstanceId(id).timers().list();
        require(active.stream().map(task -> task.getTaskDefinitionKey()).toList().equals(List.of("Review")),
            "Camunda must start with only Review");
        require(jobs.size() == 1, "Camunda must schedule one timer");
        var job = jobs.get(0);
        require(Date.from(dueAt).equals(job.getDuedate()),
            "Camunda timer must be due exactly " + minutes + " minutes after start, got " + job.getDuedate());
        if (minutes == 30) {
          ClockUtil.setCurrentTime(Date.from(STARTED_AT.plus(15, ChronoUnit.MINUTES)));
          var beforeDeadline = tasks.createTaskQuery().processInstanceId(id).list();
          require(beforeDeadline.stream().map(task -> task.getTaskDefinitionKey()).toList().equals(List.of("Review")),
              "Camunda must still have only Review at the old 15-minute deadline");
          require(management.createJobQuery().processInstanceId(id).timers().executable().count() == 0,
              "Camunda must have no executable timer at the old 15-minute deadline");
        }
        if (timeout) {
          ClockUtil.setCurrentTime(Date.from(dueAt));
          management.executeJob(job.getId());
          var escalated = tasks.createTaskQuery().processInstanceId(id).list();
          require(escalated.stream().map(task -> task.getTaskDefinitionKey()).toList().equals(List.of("Escalate")),
              "Camunda timer must cancel Review and leave only Escalate");
          tasks.complete(escalated.get(0).getId());
        } else {
          tasks.complete(active.get(0).getId());
        }
        require(runtime.createProcessInstanceQuery().processInstanceId(id).count() == 0 &&
            management.createJobQuery().processInstanceId(id).count() == 0 &&
            tasks.createTaskQuery().processInstanceId(id).count() == 0,
            "Camunda must complete and remove the timer");
        var history = engine.getHistoryService();
        var reached = history.createHistoricActivityInstanceQuery().processInstanceId(id)
            .activityId(timeout ? "TimeoutEnd" : "NormalEnd").finished().count();
        var other = history.createHistoricActivityInstanceQuery().processInstanceId(id)
            .activityId(timeout ? "NormalEnd" : "TimeoutEnd").count();
        var escalations = history.createHistoricActivityInstanceQuery().processInstanceId(id)
            .activityId("Escalate").count();
        require(reached == 1 && other == 0 && escalations == (timeout ? 1 : 0),
            "Camunda must visit only the expected branch");
      }
    } finally {
      ClockUtil.resetClock();
    }
    System.out.println("Camunda 7.24.0 boundary timer due at fixed start +" + minutes + " minutes interrupted Review and normal completion cancelled the timer");
  }

  static void flowable(org.flowable.engine.ProcessEngine engine, int minutes) {
    var dueAt = STARTED_AT.plus(minutes, ChronoUnit.MINUTES);
    var runtime = engine.getRuntimeService();
    var tasks = engine.getTaskService();
    var management = engine.getManagementService();
    var clock = ((ProcessEngineConfigurationImpl) engine.getProcessEngineConfiguration()).getClock();
    try {
      for (boolean timeout : List.of(true, false)) {
        clock.setCurrentTime(Date.from(STARTED_AT));
        var id = runtime.startProcessInstanceByKey(PROCESS).getId();
        var active = tasks.createTaskQuery().processInstanceId(id).list();
        var jobs = management.createTimerJobQuery().processInstanceId(id).list();
        require(active.stream().map(task -> task.getTaskDefinitionKey()).toList().equals(List.of("Review")),
            "Flowable must start with only Review");
        require(jobs.size() == 1, "Flowable must schedule one timer");
        var job = jobs.get(0);
        require(Date.from(dueAt).equals(job.getDuedate()),
            "Flowable timer must be due exactly " + minutes + " minutes after start, got " + job.getDuedate());
        if (minutes == 30) {
          clock.setCurrentTime(Date.from(STARTED_AT.plus(15, ChronoUnit.MINUTES)));
          var beforeDeadline = tasks.createTaskQuery().processInstanceId(id).list();
          require(beforeDeadline.stream().map(task -> task.getTaskDefinitionKey()).toList().equals(List.of("Review")),
              "Flowable must still have only Review at the old 15-minute deadline");
          require(management.createTimerJobQuery().processInstanceId(id).executable().count() == 0,
              "Flowable must have no executable timer at the old 15-minute deadline");
        }
        if (timeout) {
          clock.setCurrentTime(Date.from(dueAt));
          var executable = management.moveTimerToExecutableJob(job.getId());
          management.executeJob(executable.getId());
          var escalated = tasks.createTaskQuery().processInstanceId(id).list();
          require(escalated.stream().map(task -> task.getTaskDefinitionKey()).toList().equals(List.of("Escalate")),
              "Flowable timer must cancel Review and leave only Escalate");
          tasks.complete(escalated.get(0).getId());
        } else {
          tasks.complete(active.get(0).getId());
        }
        require(runtime.createProcessInstanceQuery().processInstanceId(id).count() == 0 &&
            management.createTimerJobQuery().processInstanceId(id).count() == 0 &&
            management.createJobQuery().processInstanceId(id).count() == 0 &&
            tasks.createTaskQuery().processInstanceId(id).count() == 0,
            "Flowable must complete and remove the timer");
        var history = engine.getHistoryService();
        var reached = history.createHistoricActivityInstanceQuery().processInstanceId(id)
            .activityId(timeout ? "TimeoutEnd" : "NormalEnd").finished().count();
        var other = history.createHistoricActivityInstanceQuery().processInstanceId(id)
            .activityId(timeout ? "NormalEnd" : "TimeoutEnd").count();
        var escalations = history.createHistoricActivityInstanceQuery().processInstanceId(id)
            .activityId("Escalate").count();
        require(reached == 1 && other == 0 && escalations == (timeout ? 1 : 0),
            "Flowable must visit only the expected branch");
      }
    } finally {
      clock.reset();
    }
    System.out.println("Flowable 7.2.0 boundary timer due at fixed start +" + minutes + " minutes interrupted Review and normal completion cancelled the timer");
  }

  private static void require(boolean condition, String message) {
    if (!condition) throw new IllegalStateException(message);
  }
}
