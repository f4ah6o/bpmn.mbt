import java.io.ByteArrayInputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

public final class Interchange {
  public static void main(String[] args) throws Exception {
    if (args.length != 1) throw new IllegalArgumentException("Provide the fixture output directory");
    var output = Path.of(args[0]);
    var straight = Files.readAllBytes(output.resolve("exported.bpmn"));
    var approval = Files.readAllBytes(output.resolve("exported-approval.bpmn"));
    var authoredApproval = Files.readAllBytes(output.resolve("exported-authored-approval.bpmn"));
    var message = System.in.readAllBytes();
    var timer = Files.readAllBytes(output.resolve("exported-boundary-timer.bpmn"));
    var updatedTimer = Files.readAllBytes(output.resolve("exported-boundary-timer-updated.bpmn"));
    testCamunda(straight, approval, authoredApproval, message, timer, updatedTimer, output);
    testFlowable(straight, approval, authoredApproval, message, timer, updatedTimer, output);
  }

  private static void testCamunda(byte[] straight, byte[] approval, byte[] authoredApproval,
      byte[] message, byte[] timer, byte[] updatedTimer, Path output) throws Exception {
    var configuration = org.camunda.bpm.engine.ProcessEngineConfiguration
        .createStandaloneInMemProcessEngineConfiguration()
        .setJdbcUrl("jdbc:h2:mem:camunda-interchange")
        .setDatabaseSchemaUpdate("true")
        .setJobExecutorActivate(false);
    var engine = configuration.buildProcessEngine();
    try {
      var repository = engine.getRepositoryService();
      repository.createDeployment()
          .addInputStream("straight.bpmn", new ByteArrayInputStream(straight))
          .addInputStream("approval.bpmn", new ByteArrayInputStream(approval))
          .addInputStream("authored-approval.bpmn", new ByteArrayInputStream(authoredApproval))
          .addInputStream("message.bpmn", new ByteArrayInputStream(message))
          .addInputStream("boundary-timer.bpmn", new ByteArrayInputStream(timer)).deploy();
      var straightId = runCamunda(engine, "InterchangeProcess", Map.of(), "Review");
      var approvalId = runCamunda(engine, "ApprovalProcess", Map.of("approved", true), "Approve");
      runCamunda(engine, "ApprovalProcess", Map.of("approved", false), "Rework");
      var authoredId = runCamunda(engine, "AuthoredApprovalProcess", Map.of("approved", true), "Approve");
      runCamunda(engine, "AuthoredApprovalProcess", Map.of("approved", false), "Escalate");
      BoundaryTimerInterchange.camunda(engine, 15);
      repository.createDeployment()
          .addInputStream("boundary-timer-updated.bpmn", new ByteArrayInputStream(updatedTimer)).deploy();
      BoundaryTimerInterchange.camunda(engine, 30);
      var messageId = MessageInterchange.camunda(engine);
      Files.writeString(output.resolve("camunda-message.bpmn"),
          org.camunda.bpm.model.bpmn.Bpmn.convertToString(repository.getBpmnModelInstance(messageId)));
      Files.writeString(output.resolve("camunda.bpmn"),
          org.camunda.bpm.model.bpmn.Bpmn.convertToString(repository.getBpmnModelInstance(straightId)));
      Files.writeString(output.resolve("camunda-authored-approval.bpmn"),
          org.camunda.bpm.model.bpmn.Bpmn.convertToString(repository.getBpmnModelInstance(authoredId)));
      Files.writeString(output.resolve("camunda-approval.bpmn"),
          org.camunda.bpm.model.bpmn.Bpmn.convertToString(repository.getBpmnModelInstance(approvalId)));
    } finally {
      engine.close();
    }
  }

  private static String runCamunda(org.camunda.bpm.engine.ProcessEngine engine,
      String key, Map<String, Object> variables, String expectedTask) {
    var runtime = engine.getRuntimeService();
    var tasks = engine.getTaskService();
    var instance = runtime.startProcessInstanceByKey(key, variables);
    var active = tasks.createTaskQuery().processInstanceId(instance.getId()).list();
    var taskKeys = active.stream().map(task -> task.getTaskDefinitionKey()).toList();
    var scenario = "Camunda 7.24.0 " + key + " " + variables;
    require(taskKeys.equals(List.of(expectedTask)),
        scenario + ": expected only " + expectedTask + ", got " + taskKeys);
    tasks.complete(active.get(0).getId());
    require(runtime.createProcessInstanceQuery().processInstanceId(instance.getId()).count() == 0,
        scenario + ": instance did not complete");
    System.out.println(scenario + " reached only " + expectedTask + " and completed");
    return instance.getProcessDefinitionId();
  }

  private static void testFlowable(byte[] straight, byte[] approval, byte[] authoredApproval,
      byte[] message, byte[] timer, byte[] updatedTimer, Path output) throws Exception {
    var configuration = org.flowable.engine.ProcessEngineConfiguration
        .createStandaloneInMemProcessEngineConfiguration()
        .setJdbcUrl("jdbc:h2:mem:flowable-interchange")
        .setDatabaseSchemaUpdate("true")
        .setAsyncExecutorActivate(false);
    var engine = configuration.buildProcessEngine();
    try {
      var repository = engine.getRepositoryService();
      repository.createDeployment()
          .addBytes("straight.bpmn", straight).addBytes("approval.bpmn", approval)
          .addBytes("authored-approval.bpmn", authoredApproval)
          .addBytes("message.bpmn", message).addBytes("boundary-timer.bpmn", timer).deploy();
      var straightId = runFlowable(engine, "InterchangeProcess", Map.of(), "Review");
      var approvalId = runFlowable(engine, "ApprovalProcess", Map.of("approved", true), "Approve");
      runFlowable(engine, "ApprovalProcess", Map.of("approved", false), "Rework");
      var authoredId = runFlowable(engine, "AuthoredApprovalProcess", Map.of("approved", true), "Approve");
      runFlowable(engine, "AuthoredApprovalProcess", Map.of("approved", false), "Escalate");
      BoundaryTimerInterchange.flowable(engine, 15);
      repository.createDeployment().addBytes("boundary-timer-updated.bpmn", updatedTimer).deploy();
      BoundaryTimerInterchange.flowable(engine, 30);
      var messageId = MessageInterchange.flowable(engine);
      var converter = new org.flowable.bpmn.converter.BpmnXMLConverter();
      Files.write(output.resolve("flowable-message.bpmn"), converter.convertToXML(repository.getBpmnModel(messageId)));
      Files.write(output.resolve("flowable.bpmn"), converter.convertToXML(repository.getBpmnModel(straightId)));
      Files.write(output.resolve("flowable-authored-approval.bpmn"),
          converter.convertToXML(repository.getBpmnModel(authoredId)));
      Files.write(output.resolve("flowable-approval.bpmn"),
          converter.convertToXML(repository.getBpmnModel(approvalId)));
    } finally {
      engine.close();
    }
  }

  private static String runFlowable(org.flowable.engine.ProcessEngine engine,
      String key, Map<String, Object> variables, String expectedTask) {
    var runtime = engine.getRuntimeService();
    var tasks = engine.getTaskService();
    var instance = runtime.startProcessInstanceByKey(key, variables);
    var active = tasks.createTaskQuery().processInstanceId(instance.getId()).list();
    var taskKeys = active.stream().map(task -> task.getTaskDefinitionKey()).toList();
    var scenario = "Flowable 7.2.0 " + key + " " + variables;
    require(taskKeys.equals(List.of(expectedTask)),
        scenario + ": expected only " + expectedTask + ", got " + taskKeys);
    tasks.complete(active.get(0).getId());
    require(runtime.createProcessInstanceQuery().processInstanceId(instance.getId()).count() == 0,
        scenario + ": instance did not complete");
    System.out.println(scenario + " reached only " + expectedTask + " and completed");
    return instance.getProcessDefinitionId();
  }

  private static void require(boolean condition, String operation) {
    if (!condition) throw new IllegalStateException(operation);
  }
}
