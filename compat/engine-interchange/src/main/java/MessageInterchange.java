import java.util.List;
import java.util.function.Consumer;
import java.util.function.LongSupplier;
import java.util.function.Supplier;

final class MessageInterchange {
  private static final String PROCESS = "NotificationProcess";
  private static final String MESSAGE = "review-ready";
  private static final String OLD_MESSAGE = "review-pending";
  private static final String WRONG_MESSAGE = "wrong-notification";
  private static final String TASK = "ReviewNotification";

  private record Task(String id, String key) {}

  private record WaitingCase(String definitionId, LongSupplier live, LongSupplier subscriptionCount,
      Supplier<List<Task>> tasks, Consumer<String> deliver, Consumer<String> reject, Consumer<String> complete) {}

  static String camunda(org.camunda.bpm.engine.ProcessEngine engine) {
    return exercise("Camunda 7.24.0", startCamunda(engine, "case-A"), startCamunda(engine, "case-B"));
  }

  private static WaitingCase startCamunda(org.camunda.bpm.engine.ProcessEngine engine, String key) {
    var runtime = engine.getRuntimeService();
    var tasks = engine.getTaskService();
    var instance = runtime.startProcessInstanceByKey(PROCESS, key);
    var id = instance.getId();
    Consumer<String> deliver = name -> runtime.createMessageCorrelation(name).processInstanceId(id).correlate();
    return new WaitingCase(instance.getProcessDefinitionId(),
        () -> runtime.createProcessInstanceQuery().processInstanceId(id).count(),
        () -> runtime.createExecutionQuery().processInstanceId(id).messageEventSubscriptionName(MESSAGE).count(),
        () -> tasks.createTaskQuery().processInstanceId(id).list().stream()
            .map(task -> new Task(task.getId(), task.getTaskDefinitionKey())).toList(),
        deliver,
        name -> {
          try {
            deliver.accept(name);
          } catch (org.camunda.bpm.engine.MismatchingMessageCorrelationException expected) {
            return;
          }
          throw new IllegalStateException("Camunda delivered an unmatched message " + name + " to " + key);
        },
        taskId -> tasks.complete(taskId));
  }

  static String flowable(org.flowable.engine.ProcessEngine engine) {
    return exercise("Flowable 7.2.0", startFlowable(engine, "case-A"), startFlowable(engine, "case-B"));
  }

  private static WaitingCase startFlowable(org.flowable.engine.ProcessEngine engine, String key) {
    var runtime = engine.getRuntimeService();
    var tasks = engine.getTaskService();
    var instance = runtime.startProcessInstanceByKey(PROCESS, key);
    var id = instance.getId();
    Supplier<org.flowable.engine.runtime.ExecutionQuery> subscription =
        () -> runtime.createExecutionQuery().processInstanceId(id).messageEventSubscriptionName(MESSAGE);
    var waiting = subscription.get().singleResult();
    require(waiting != null, "Flowable did not create the message subscription for " + key);
    var executionId = waiting.getId();
    Consumer<String> deliver = name -> runtime.messageEventReceived(name, executionId);
    return new WaitingCase(instance.getProcessDefinitionId(),
        () -> runtime.createProcessInstanceQuery().processInstanceId(id).count(),
        () -> subscription.get().count(),
        () -> tasks.createTaskQuery().processInstanceId(id).list().stream()
            .map(task -> new Task(task.getId(), task.getTaskDefinitionKey())).toList(),
        deliver,
        name -> {
          try {
            deliver.accept(name);
          } catch (org.flowable.common.engine.api.FlowableException expected) {
            // Do not accept unrelated engine failures as successful negative tests.
            if (expected.getMessage() != null && expected.getMessage()
                .contains("does not have a subscription to a message event with name '" + name + "'")) return;
            throw expected;
          }
          throw new IllegalStateException("Flowable delivered an unmatched message " + name + " to " + key);
        },
        taskId -> tasks.complete(taskId));
  }

  private static String exercise(String engine, WaitingCase first, WaitingCase second) {
    assertWaiting(first, engine + " initial A");
    assertWaiting(second, engine + " initial B");

    for (var rejected : List.of(OLD_MESSAGE, WRONG_MESSAGE)) {
      first.reject().accept(rejected);
      assertWaiting(first, engine + " A after " + rejected);
      assertWaiting(second, engine + " B after " + rejected + " to A");
    }

    first.deliver().accept(MESSAGE);
    var firstTask = onlyReview(first, engine + " A");
    assertWaiting(second, engine + " B after message to A");

    first.reject().accept(MESSAGE);
    require(onlyReview(first, engine + " A after duplicate").equals(firstTask),
        engine + " duplicate message replaced A's task");
    assertWaiting(second, engine + " B after duplicate to A");

    second.deliver().accept(MESSAGE);
    var secondTask = onlyReview(second, engine + " B");
    require(!secondTask.id().equals(firstTask.id()), engine + " cases should have distinct review tasks");
    require(onlyReview(first, engine + " A after message to B").equals(firstTask),
        engine + " B's message changed A's task");

    first.complete().accept(firstTask.id());
    assertFinished(first, engine + " completed A");
    require(onlyReview(second, engine + " B after completing A").equals(secondTask),
        engine + " completing A changed B's task");
    second.complete().accept(secondTask.id());
    assertFinished(second, engine + " completed B");
    System.out.println(engine + " targeted each valid message to one waiting case;"
        + " rejected review-pending, the wrong name and the duplicate; completed both");
    return first.definitionId();
  }

  private static void assertWaiting(WaitingCase scenario, String label) {
    require(scenario.live().getAsLong() == 1 && scenario.subscriptionCount().getAsLong() == 1
        && scenario.tasks().get().isEmpty(), label + ": expected a live waiting case with no user task");
  }

  private static Task onlyReview(WaitingCase scenario, String label) {
    var active = scenario.tasks().get();
    require(scenario.live().getAsLong() == 1 && scenario.subscriptionCount().getAsLong() == 0
        && active.size() == 1 && active.get(0).key().equals(TASK),
        label + ": expected one review task and no remaining message subscription, got " + active);
    return active.get(0);
  }

  private static void assertFinished(WaitingCase scenario, String label) {
    require(scenario.live().getAsLong() == 0 && scenario.subscriptionCount().getAsLong() == 0
        && scenario.tasks().get().isEmpty(), label + ": expected a completed case with no subscription or task");
  }

  private static void require(boolean condition, String operation) {
    if (!condition) throw new IllegalStateException(operation);
  }
}
