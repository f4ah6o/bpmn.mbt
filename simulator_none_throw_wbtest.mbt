///|
fn none_throw_workflow(
  marker : String,
  extra~ : String = "",
  root~ : String = "",
) -> String {
  let xml =
    $|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
    $|  xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
    $|  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    $|  xmlns:t="urn:milestone" xmlns:vendor="urn:vendor" targetNamespace="urn:milestone">
    $|  \{root}
    $|  <process id="Approval">
    $|    <startEvent id="Start"/>\{marker}<userTask id="Review"/><endEvent id="End"/>
    $|    <sequenceFlow id="A" sourceRef="Start" targetRef="Recorded"/>
    $|    <sequenceFlow id="B" sourceRef="Recorded" targetRef="Review"/>
    $|    <sequenceFlow id="C" sourceRef="Review" targetRef="End"/>
    $|    \{extra}
    $|  </process>
    $|</definitions>
  xml
}

///|
test "none intermediate throw steps without a trigger and preserves BPMN XML" {
  for
    marker in [
      "<intermediateThrowEvent id=\"Recorded\" name=\"Application recorded\"/>",
      "<intermediateThrowEvent id=\"Recorded\"><documentation>Milestone</documentation><incoming>t:A</incoming><outgoing>t:B</outgoing></intermediateThrowEvent>",
      "<flowElement id=\"Recorded\" xsi:type=\"bpmn:tIntermediateThrowEvent\"/>",
    ] {
    let (doc, _) = parse(none_throw_workflow(marker))
    let before = stringify(doc)
    assert_eq(
      validate_simulation(doc, "Approval").map(issue => issue.message),
      [],
    )
    let sim = Simulator::new(doc, "Approval")
    assert_eq(sim.state().tokens.map(token => token.at), ["Start"])
    for at in ["Recorded", "Review", "End"] {
      let state = sim.step()
      assert_eq(state.tokens.map(token => token.at), [at])
      assert_eq(state.diagnostics.length(), 0)
    }
    let finished = sim.step()
    assert_eq(finished.tokens.length(), 0)
    assert_eq(finished.transitions.filter_map(step => step.via), ["A", "B", "C"])
    assert_true(
      finished.transitions.any(step => {
        step.action == "flow" &&
        step.from == Some("Recorded") &&
        step.to == Some("Review") &&
        step.via == Some("B")
      }),
    )
    assert_eq(stringify(doc), before)
  }
}

///|
test "none intermediate throw preflight rejects ambiguous or executable variants" {
  let plain = "<intermediateThrowEvent id=\"Recorded\"/>"
  let invalid = [
    none_throw_workflow(
      "<intermediateThrowEvent id=\"Recorded\"><signalEventDefinition/></intermediateThrowEvent>",
    ),
    none_throw_workflow(
      "<intermediateThrowEvent id=\"Recorded\"><eventDefinitionRef>t:D</eventDefinitionRef></intermediateThrowEvent>",
      root="<signalEventDefinition id=\"D\"/>",
    ),
    none_throw_workflow(
      "<intermediateThrowEvent id=\"Recorded\"><eventDefinitionRef>t:Missing</eventDefinitionRef></intermediateThrowEvent>",
    ),
    none_throw_workflow(
      "<intermediateThrowEvent id=\"Recorded\"><signalEventDefinition/><eventDefinitionRef>t:Missing</eventDefinitionRef></intermediateThrowEvent>",
    ),
    none_throw_workflow(
      "<intermediateThrowEvent id=\"Recorded\"><dataInput id=\"D\"/><dataInputAssociation/></intermediateThrowEvent>",
    ),
    none_throw_workflow(
      "<intermediateThrowEvent id=\"Recorded\"><extensionElements><vendor:run/></extensionElements></intermediateThrowEvent>",
    ),
    none_throw_workflow(
      "<intermediateThrowEvent id=\"Recorded\" vendor:action=\"run\"/>",
    ),
    none_throw_workflow(
      "<intermediateThrowEvent id=\"Recorded\" xsi:type=\"vendor:tUnknown\"/>",
    ),
    none_throw_workflow(
      "<intermediateThrowEvent id=\"Recorded\"><incoming>A</incoming><outgoing>A</outgoing></intermediateThrowEvent>",
    ),
    none_throw_workflow(
      plain,
      extra="<sequenceFlow id=\"X\" sourceRef=\"Recorded\" targetRef=\"End\"/>",
    ),
    none_throw_workflow(
      plain,
      extra="<sequenceFlow id=\"X\" sourceRef=\"Review\" targetRef=\"Recorded\"/>",
    ),
    none_throw_workflow(plain, extra="<task id=\"Recorded\"/>"),
    none_throw_workflow(plain).replace(
      old="targetRef=\"Review\"/>",
      new="targetRef=\"Review\"><conditionExpression>true</conditionExpression></sequenceFlow>",
    ),
    none_throw_workflow(plain).replace(
      old="targetRef=\"Recorded\"/>",
      new="targetRef=\"Recorded\"><conditionExpression>true</conditionExpression></sequenceFlow>",
    ),
  ]
  for xml in invalid {
    let (doc, _) = parse(xml)
    assert_true(
      validate_simulation(doc, "Approval").any(issue => {
        issue.code == "simulation-unsupported" &&
        issue.element_id == Some("Recorded")
      }),
    )
  }
}
