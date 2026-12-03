import java.nio.file.Files;
import java.nio.file.Path;

public final class Interchange {
  public static void main(String[] args) throws Exception {
    if (args.length != 2) throw new IllegalArgumentException("Provide exported BPMN and an output directory");
    var xml = Files.readString(Path.of(args[0]));
    var output = Path.of(args[1]);
    Files.writeString(output.resolve("camunda.bpmn"), testCamunda(xml));
    Files.write(output.resolve("flowable.bpmn"), testFlowable(xml));
  }

  private static String testCamunda(String xml) {
    var configuration = org.camunda.bpm.engine.ProcessEngineConfiguration
        .createStandaloneInMemProcessEngineConfiguration()
        .setJdbcUrl("jdbc:h2:mem:camunda-interchange")
        .setDatabaseSchemaUpdate("true")
        .setJobExecutorActivate(false);
    var engine = configuration.buildProcessEngine();
    try {
      engine.getRepositoryService().createDeployment()
          .addString("interchange.bpmn", xml).deploy();
      var instance = engine.getRuntimeService().startProcessInstanceByKey("InterchangeProcess");
      var task = engine.getTaskService().createTaskQuery()
          .processInstanceId(instance.getId()).singleResult();
      require(task != null && task.getTaskDefinitionKey().equals("Review"), "Camunda user task");
      engine.getTaskService().complete(task.getId());
      require(engine.getRuntimeService().createProcessInstanceQuery()
          .processInstanceId(instance.getId()).count() == 0, "Camunda completion");
      System.out.println("Camunda 7.24.0 deployed and completed the exported process");
      var model = engine.getRepositoryService().getBpmnModelInstance(instance.getProcessDefinitionId());
      return org.camunda.bpm.model.bpmn.Bpmn.convertToString(model);
    } finally {
      engine.close();
    }
  }

  private static byte[] testFlowable(String xml) {
    var configuration = org.flowable.engine.ProcessEngineConfiguration
        .createStandaloneInMemProcessEngineConfiguration()
        .setJdbcUrl("jdbc:h2:mem:flowable-interchange")
        .setDatabaseSchemaUpdate("true")
        .setAsyncExecutorActivate(false);
    var engine = configuration.buildProcessEngine();
    try {
      engine.getRepositoryService().createDeployment()
          .addString("interchange.bpmn", xml).deploy();
      var instance = engine.getRuntimeService().startProcessInstanceByKey("InterchangeProcess");
      var task = engine.getTaskService().createTaskQuery()
          .processInstanceId(instance.getId()).singleResult();
      require(task != null && task.getTaskDefinitionKey().equals("Review"), "Flowable user task");
      engine.getTaskService().complete(task.getId());
      require(engine.getRuntimeService().createProcessInstanceQuery()
          .processInstanceId(instance.getId()).count() == 0, "Flowable completion");
      System.out.println("Flowable 7.2.0 deployed and completed the exported process");
      var model = engine.getRepositoryService().getBpmnModel(instance.getProcessDefinitionId());
      return new org.flowable.bpmn.converter.BpmnXMLConverter().convertToXML(model);
    } finally {
      engine.close();
    }
  }

  private static void require(boolean condition, String operation) {
    if (!condition) throw new IllegalStateException(operation);
  }
}
