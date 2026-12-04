///|
let task_default_fixture : String =
  #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:foreign="urn:external" targetNamespace="urn:tasks">
  #|  <process id="P">
  #|    <startEvent id="Start"/>
  #|    <userTask id="Review" xmlns:local="urn:tasks" default="Fallback"/>
  #|    <endEvent id="First"/><endEvent id="Second"/><endEvent id="Exception"/>
  #|    <sequenceFlow id="In" sourceRef="Start" targetRef="Review"/>
  #|    <sequenceFlow id="FirstRoute" sourceRef="Review" targetRef="First"/>
  #|    <sequenceFlow id="Fallback" sourceRef="Review" targetRef="Exception"/>
  #|    <sequenceFlow id="SecondRoute" sourceRef="Review" targetRef="Second"/>
  #|  </process>
  #|  <process id="Q">
  #|    <task id="Other"/><endEvent id="OtherEnd"/>
  #|    <sequenceFlow id="OtherRoute" sourceRef="Other" targetRef="OtherEnd"/>
  #|  </process>
  #|</definitions>

///|
test "task default leaves all ordinary routes in sequence flow order" {
  let cases = [
    ("default=\"Fallback\"", ["FirstRoute", "SecondRoute"]),
    (
      "default=\" &#9;local:Fallback&#10;&#13; \"",
      ["FirstRoute", "SecondRoute"],
    ),
    ("foreign:default=\"Fallback\"", ["FirstRoute", "Fallback", "SecondRoute"]),
    ("", ["FirstRoute", "Fallback", "SecondRoute"]),
  ]
  for entry in cases {
    let (attribute, expected) = entry
    let doc = parse(
        task_default_fixture.replace(old="default=\"Fallback\"", new=attribute),
      ).0
    let before = stringify(doc)
    assert_eq(validate_simulation(doc, "P").length(), 0)
    let sim = Simulator::new(doc, "P")
    assert_eq(sim.step().tokens.map(token => token.at), ["Review"])
    let routed = sim.step()
    assert_eq(routed.tokens.map(token => token.arrived_by.unwrap()), expected)
    assert_eq(
      routed.transitions[2:]
      .to_array()
      .map(transition => transition.via.unwrap()),
      expected,
    )
    assert_eq(sim.reset().tokens.map(token => token.at), ["Start"])
    assert_eq(stringify(doc), before)
  }
  let (only_default, _) = parse(
    task_default_fixture
    .replace(
      old="<sequenceFlow id=\"FirstRoute\" sourceRef=\"Review\" targetRef=\"First\"/>",
      new="",
    )
    .replace(
      old="<sequenceFlow id=\"SecondRoute\" sourceRef=\"Review\" targetRef=\"Second\"/>",
      new="",
    ),
  )
  let sim = Simulator::new(only_default, "P")
  ignore(sim.step())
  assert_eq(sim.step().tokens.map(token => token.at), ["Exception"])
}

///|
test "task default recognizes standard declared tasks and typed flow elements" {
  let fixture = task_default_fixture.replace(
    old="<definitions ",
    new="<definitions xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" xmlns:b=\"http://www.omg.org/spec/BPMN/20100524/MODEL\" ",
  )
  for
    (tag, replacement, expected) in [
      ("userTask", "task", ["FirstRoute", "SecondRoute"]),
      (
        "userTask",
        "flowElement xsi:type=\"b:tUserTask\"",
        ["FirstRoute", "SecondRoute"],
      ),
      (
        "userTask",
        "task xsi:type=\"b:tUserTask\"",
        ["FirstRoute", "SecondRoute"],
      ),
      (
        "sequenceFlow",
        "flowElement xsi:type=\"b:tSequenceFlow\"",
        ["FirstRoute", "SecondRoute"],
      ),
      (
        "userTask",
        "task xmlns:b=\"urn:external\" xsi:type=\"b:tUserTask\"",
        ["FirstRoute", "Fallback", "SecondRoute"],
      ),
      (
        "userTask",
        "task xsi:type=\"b:UserTask\"",
        ["FirstRoute", "Fallback", "SecondRoute"],
      ),
    ] {
    let marker = if tag == "sequenceFlow" {
      " id=\"Fallback\""
    } else {
      " id=\"Review\""
    }
    let doc = parse(
        fixture.replace(old="<" + tag + marker, new="<" + replacement + marker),
      ).0
    assert_eq(validate_simulation(doc, "P").map(issue => issue.message), [])
    let sim = Simulator::new(doc, "P")
    assert_eq(sim.step().tokens.map(token => token.at), ["Review"])
    assert_eq(
      sim.step().tokens.map(token => token.arrived_by.unwrap()),
      expected,
    )
  }
}

///|
test "task default rejects references that do not identify an outgoing flow" {
  for
    value in [
      "Missing", "foreign:Fallback", "local:Fallback:extra", "", " &#9; ", "In",
      "First", "OtherRoute", "&#160;Fallback&#160;",
    ] {
    let doc = parse(
        task_default_fixture.replace(
          old="default=\"Fallback\"",
          new="default=\"" + value + "\"",
        ),
      ).0
    let issues = validate_simulation(doc, "P")
    assert_eq(issues.length(), 1)
    assert_eq(issues[0].element_id, Some("Review"))
    assert_eq(issues[0].code, "simulation-unsupported")
    assert_true(issues[0].message.has_prefix("Task default"))
    let created = Ok(Simulator::new(doc, "P")) catch { error => Err(error) }
    assert_true(created is Err(_))
  }
  let (ambiguous, _) = parse(
    task_default_fixture.replace(old="id=\"OtherRoute\"", new="id=\"Fallback\""),
  )
  assert_true(
    validate_simulation(ambiguous, "P").any(issue => {
      issue.element_id == Some("Review") &&
      issue.message.has_prefix("Task default")
    }),
  )
}

///|
test "padded task xsi type is resolved only for task default routing" {
  let fixture = task_default_fixture
    .replace(
      old="<definitions ",
      new="<definitions xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" xmlns:b=\"http://www.omg.org/spec/BPMN/20100524/MODEL\" ",
    )
    .replace(
      old="<userTask ",
      new="<b:task xsi:type=\" &#9;b:tUserTask&#13; \" ",
    )
  let (doc, _) = parse(fixture)
  assert_eq(doc.lookup("Review").unwrap().kind, "bpmn:Task")
  let before = stringify(doc)
  assert_true(before.contains("b:tUserTask"))
  assert_eq(validate_simulation(doc, "P").map(issue => issue.message), [])
  let sim = Simulator::new(doc, "P")
  assert_eq(sim.step().tokens.map(token => token.at), ["Review"])
  let routed = sim.step()
  assert_eq(routed.tokens.map(token => token.arrived_by.unwrap()), [
    "FirstRoute", "SecondRoute",
  ])
  assert_eq(routed.transitions[2:].to_owned().map(t => t.via.unwrap()), [
    "FirstRoute", "SecondRoute",
  ])
  assert_eq(sim.reset().tokens.map(token => token.at), ["Start"])
  assert_eq(stringify(doc), before)

  let (wrong, _) = parse(
    fixture.replace(old="default=\"Fallback\"", new="default=\"In\""),
  )
  let issues = validate_simulation(wrong, "P")
  assert_eq(issues.length(), 1)
  assert_eq(issues[0].element_id, Some("Review"))
  assert_eq(issues[0].code, "simulation-unsupported")
  assert_true(issues[0].message.has_prefix("Task default"))
  let created = Ok(Simulator::new(wrong, "P")) catch { error => Err(error) }
  assert_true(created is Err(_))

  let (foreign, _) = parse(
    fixture.replace(
      old="<b:task xsi:type=\" &#9;b:tUserTask&#13; \"",
      new="<b:task xmlns:foreign=\"urn:local\" xsi:type=\" &#9;foreign:tUserTask&#13; \"",
    ),
  )
  assert_eq(validate_simulation(foreign, "P").map(issue => issue.message), [])
  let sim = Simulator::new(foreign, "P")
  ignore(sim.step())
  assert_eq(sim.step().tokens.map(token => token.arrived_by.unwrap()), [
    "FirstRoute", "Fallback", "SecondRoute",
  ])

  let (abstract_head, _) = parse(
    fixture.replace(old="<b:task ", new="<b:flowElement "),
  )
  assert_true(
    validate_simulation(abstract_head, "P").any(issue => {
      issue.element_id == Some("Review") &&
      issue.message == "Unsupported execution semantics for bpmn:FlowElement"
    }),
  )
}

///|
test "task default preserves conditional rejection and explicit exclusive routing" {
  let conditional = "<sequenceFlow id=\"FirstRoute\" sourceRef=\"Review\" targetRef=\"First\">" +
    "<conditionExpression>true</conditionExpression></sequenceFlow>"
  let (task, _) = parse(
    task_default_fixture.replace(
      old="<sequenceFlow id=\"FirstRoute\" sourceRef=\"Review\" targetRef=\"First\"/>",
      new=conditional,
    ),
  )
  assert_eq(validate_simulation(task, "P").map(issue => issue.message), [
    "Conditional flows require an exclusive or inclusive gateway",
  ])
  let (gateway, _) = parse(
    task_default_fixture.replace(old="<userTask ", new="<exclusiveGateway "),
  )
  let sim = Simulator::new(gateway, "P")
  ignore(sim.step())
  assert_eq(sim.step().diagnostics.map(issue => issue.code), [
    "simulation-choice",
  ])
  assert_eq(sim.step(choice="Fallback").tokens.map(token => token.at), [
    "Exception",
  ])
}
