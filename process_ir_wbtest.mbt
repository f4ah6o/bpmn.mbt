///|
test "export_process_ir handles comments, CDATA, > in attributes, namespaces, timers, and extensions" {
  let xml =
    #|<?xml version="1.0" encoding="UTF-8"?>
    #|<b:definitions xmlns:b="http://www.omg.org/spec/BPMN/20100524/MODEL"
    #|               xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    #|               xmlns:bpms="https://bpms.mbt/ns/work"
    #|               id="Defs_ir"
    #|               expressionLanguage="feel">
    #|  <b:process id="P_main" name="Amount > 100 Review" isExecutable="true">
    #|    <!-- <b:userTask id="ghostTask" name="Should be ignored"/> -->
    #|    <b:laneSet id="LaneSet_1">
    #|      <b:lane id="Lane_patron" name="Patron">
    #|        <b:flowNodeRef>start_1</b:flowNodeRef>
    #|        <b:flowNodeRef>task_1</b:flowNodeRef>
    #|      </b:lane>
    #|    </b:laneSet>
    #|    <b:startEvent id="start_1" name="Start"/>
    #|    <b:userTask id="task_1" name="Check amount > 100">
    #|      <b:extensionElements>
    #|        <bpms:work candidateRole="library.counter" formRef="review-form"/>
    #|      </b:extensionElements>
    #|    </b:userTask>
    #|    <b:exclusiveGateway id="gw_1" name="Decision" default="flow_default"/>
    #|    <b:intermediateCatchEvent id="timer_1" name="Wait 10s">
    #|      <b:timerEventDefinition id="TimerDef_1">
    #|        <b:timeDuration xsi:type="b:tFormalExpression">PT10S</b:timeDuration>
    #|      </b:timerEventDefinition>
    #|    </b:intermediateCatchEvent>
    #|    <b:endEvent id="end_ok" name="Done"/>
    #|    <b:endEvent id="end_fallback" name="Fallback"/>
    #|    <b:sequenceFlow id="flow_1" sourceRef="start_1" targetRef="task_1"/>
    #|    <b:sequenceFlow id="flow_2" sourceRef="task_1" targetRef="gw_1"/>
    #|    <b:sequenceFlow id="flow_high" sourceRef="gw_1" targetRef="timer_1">
    #|      <b:conditionExpression xsi:type="b:tFormalExpression"><![CDATA[=amount > 100 and status = "ok"]]></b:conditionExpression>
    #|    </b:sequenceFlow>
    #|    <b:sequenceFlow id="flow_default" sourceRef="gw_1" targetRef="end_fallback"/>
    #|    <b:sequenceFlow id="flow_3" sourceRef="timer_1" targetRef="end_ok"/>
    #|  </b:process>
    #|  <b:process id="P_secondary" name="Secondary" isExecutable="false">
    #|    <b:startEvent id="s2"/>
    #|    <b:endEvent id="e2"/>
    #|    <b:sequenceFlow id="f2" sourceRef="s2" targetRef="e2"/>
    #|  </b:process>
    #|</b:definitions>
  let (doc, _) = parse(xml)
  let ir = export_process_ir(doc)
  guard ir is Object(root) else { fail("expected object") }
  assert_eq(root.get("ir_version"), Some(Json::string("bpmn.mbt/process-ir@1")))
  assert_eq(root.get("definitions_id"), Some(Json::string("Defs_ir")))
  assert_eq(root.get("expression_language"), Some(Json::string("feel")))
  guard root.get("processes") is Some(Array(procs)) else {
    fail("expected processes array")
  }
  assert_eq(procs.length(), 2)

  // Inspect first process
  guard procs[0] is Object(p0) else { fail("expected process object") }
  assert_eq(p0.get("id"), Some(Json::string("P_main")))
  assert_eq(p0.get("name"), Some(Json::string("Amount > 100 Review")))
  assert_eq(p0.get("is_executable"), Some(Json::boolean(true)))

  guard p0.get("nodes") is Some(Array(nodes)) else { fail("expected nodes") }
  // ghostTask in XML comment must NOT appear
  assert_eq(nodes.length(), 6)
  for n in nodes {
    guard n is Object(no) else { fail("expected node object") }
    assert_not_eq(no.get("id"), Some(Json::string("ghostTask")))
  }

  // Verify UserTask with > in name and bpms:work extension
  guard nodes[1] is Object(task) else { fail("expected task") }
  assert_eq(task.get("id"), Some(Json::string("task_1")))
  assert_eq(task.get("kind"), Some(Json::string("UserTask")))
  assert_eq(task.get("name"), Some(Json::string("Check amount > 100")))
  guard task.get("extensions") is Some(Array(exts)) && exts.length() == 1 else {
    fail("expected 1 extension")
  }
  guard exts[0] is Object(ext0) else { fail("expected ext object") }
  assert_eq(
    ext0.get("namespace"),
    Some(Json::string("https://bpms.mbt/ns/work")),
  )
  assert_eq(ext0.get("local_name"), Some(Json::string("work")))
  guard ext0.get("attributes") is Some(Object(ext_attrs)) else {
    fail("expected ext attrs")
  }
  assert_eq(
    ext_attrs.get("candidateRole"),
    Some(Json::string("library.counter")),
  )
  assert_eq(ext_attrs.get("formRef"), Some(Json::string("review-form")))

  // Verify TimerEventDefinition
  guard nodes[3] is Object(timer) else { fail("expected timer") }
  assert_eq(timer.get("id"), Some(Json::string("timer_1")))
  guard timer.get("event_definitions") is Some(Array(defs)) && defs.length() == 1 else {
    fail("expected 1 timer event definition")
  }
  guard defs[0] is Object(tdef) else { fail("expected timer def object") }
  assert_eq(tdef.get("kind"), Some(Json::string("TimerEventDefinition")))
  assert_eq(tdef.get("time_duration"), Some(Json::string("PT10S")))

  // Verify CDATA condition expression & default flow flag
  guard p0.get("flows") is Some(Array(flows)) && flows.length() == 5 else {
    fail("expected 5 flows")
  }
  guard flows[2] is Object(f_high) else { fail("expected flow_high") }
  assert_eq(f_high.get("is_default"), Some(Json::boolean(false)))
  guard f_high.get("condition") is Some(Object(cond)) else {
    fail("expected condition object")
  }
  assert_eq(
    cond.get("expression"),
    Some(Json::string("=amount > 100 and status = \"ok\"")),
  )
  assert_eq(cond.get("language"), Some(Json::string("feel")))

  guard flows[3] is Object(f_def) else { fail("expected flow_default") }
  assert_eq(f_def.get("is_default"), Some(Json::boolean(true)))

  // Verify lanes
  guard p0.get("lanes") is Some(Array(lanes)) && lanes.length() == 1 else {
    fail("expected 1 lane")
  }
  guard lanes[0] is Object(lane0) else { fail("expected lane object") }
  assert_eq(lane0.get("id"), Some(Json::string("Lane_patron")))

  // Verify process_id filter
  let filtered = export_process_ir(doc, process_id="P_secondary")
  guard filtered is Object(froot) &&
    froot.get("processes") is Some(Array(fprocs)) else {
    fail("expected filtered processes")
  }
  assert_eq(fprocs.length(), 1)
  guard fprocs[0] is Object(fp0) else { fail("expected p_secondary") }
  assert_eq(fp0.get("id"), Some(Json::string("P_secondary")))
  assert_eq(fp0.get("is_executable"), Some(Json::boolean(false)))

  // Verify deterministic serialization
  assert_eq(export_process_ir(doc).stringify(), ir.stringify())
}

///|
test "export_process_ir raises unknown-process for missing process_id" {
  let xml =
    #|<?xml version="1.0" encoding="UTF-8"?>
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D1">
    #|  <process id="P1" isExecutable="true">
    #|    <startEvent id="s1"/>
    #|    <endEvent id="e1"/>
    #|    <sequenceFlow id="f1" sourceRef="s1" targetRef="e1"/>
    #|  </process>
    #|</definitions>
  let (doc, _) = parse(xml)
  let failed = try {
    ignore(export_process_ir(doc, process_id="P_missing"))
    false
  } catch {
    @model.Failure::Failure(diag) => diag.code == "unknown-process"
  }
  assert_eq(failed, true)
}
