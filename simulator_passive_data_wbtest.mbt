///|
let approval_with_data : String =
  #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:b="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:m="urn:approval" xmlns:ext="urn:extension" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" targetNamespace="urn:approval">
  #|  <process id="P">
  #|    <startEvent id="S"><outgoing>m:F1</outgoing></startEvent>
  #|    <userTask id="T">
  #|      <incoming>m:F1</incoming><outgoing>m:F2</outgoing>
  #|      <ioSpecification><dataInput id="Input"/><inputSet><dataInputRefs>Input</dataInputRefs></inputSet><outputSet/></ioSpecification>
  #|      <dataInputAssociation id="Read"><sourceRef>Form</sourceRef><targetRef>Input</targetRef></dataInputAssociation>
  #|    </userTask>
  #|    <endEvent id="E"><incoming>m:F2</incoming></endEvent>
  #|    <dataObject id="Data"/>
  #|    <dataObjectReference id="Form" dataObjectRef="Data"/>
  #|    <sequenceFlow id="F2" sourceRef="m:T" targetRef="m:E"/>
  #|    <sequenceFlow id="F1" sourceRef="m:S" targetRef="m:T"/>
  #|  </process>
  #|</definitions>

///|
test "passive BPMN data and an input association preserve approval execution and XML" {
  for
    xml in [
      approval_with_data,
      approval_with_data
      .replace(
        old="<dataObject id=",
        new="<b:dataObject xsi:type=\"b:tDataObject\" id=",
      )
      .replace(
        old="<dataObjectReference id=",
        new="<flowElement xsi:type=\"tDataObjectReference\" id=",
      ),
    ] {
    let (doc, diagnostics) = parse(xml)
    assert_eq(diagnostics.length(), 0)
    let before = stringify(doc)
    assert_eq(validate_simulation(doc, "P").length(), 0)
    let sim = Simulator::new(doc, "P")
    assert_eq(sim.state().tokens.map(token => token.at), ["S"])
    for at in ["T", "E"] {
      let state = sim.step()
      assert_eq(state.tokens.map(token => token.at), [at])
      assert_eq(state.diagnostics.length(), 0)
    }
    let finished = sim.step()
    assert_eq(finished.tokens.length(), 0)
    assert_eq(finished.diagnostics.length(), 0)
    assert_eq(finished.transitions.filter_map(transition => transition.via), [
      "F1", "F2",
    ])
    assert_eq(stringify(doc), before)
  }
}

///|
test "passive BPMN data remain invalid endpoints of sequence flows" {
  let (doc, _) = parse(
    approval_with_data.replace(
      old="</process>",
      new="<sequenceFlow id=\"Invalid\" sourceRef=\"m:Data\" targetRef=\"m:Form\"/></process>",
    ),
  )
  let issues = validate_simulation(doc, "P")
  assert_eq(issues.map(issue => (issue.element_id, issue.message)), [
    (
      Some("Invalid"),
      "Sequence flow requires a flow node in the same scope for sourceRef",
    ),
    (
      Some("Invalid"),
      "Sequence flow requires a flow node in the same scope for targetRef",
    ),
  ])
  for
    (attribute, original, flow) in [
      ("sourceRef", "m:T", "F2"),
      ("targetRef", "m:T", "F1"),
    ] {
    for data in ["Data", "Form"] {
      let xml = approval_with_data.replace(
        old=attribute + "=\"" + original + "\"",
        new=attribute + "=\"m:" + data + "\"",
      )
      let (doc, _) = parse(xml)
      assert_eq(
        doc
        .resolve_ref_attribute(doc.lookup(flow).unwrap(), attribute)
        .bind(e => e.id()),
        Some(data),
      )
      let issues = validate_simulation(doc, "P")
      assert_true(
        issues.any(issue => {
          issue.code == "simulation-unsupported" &&
          issue.element_id == Some(flow) &&
          issue.message ==
          "Sequence flow requires a flow node in the same scope for " +
          attribute
        }),
      )
      let result = Ok(Simulator::new(doc, "P")) catch { error => Err(error) }
      assert_true(result is Err(_))
    }
  }
}

///|
test "passive BPMN data exemption requires a standard declaration and scope" {
  for
    replacement in [
      "<ext:dataObject xsi:type=\"b:tDataObject\" id=\"Data\"/>", "<task xsi:type=\"b:tDataObject\" id=\"Data\"/>",
      "<flowElement xsi:type=\"b:DataObject\" id=\"Data\"/>", "<dataObject xmlns:b=\"urn:extension\" xsi:type=\"b:tDataObject\" id=\"Data\"/>",
      "<dataObject xsi:nil=\"false\" id=\"Data\"/>",
    ] {
    let (doc, _) = parse(
      approval_with_data.replace(
        old="<dataObject id=\"Data\"/>",
        new=replacement,
      ),
    )
    let issues = validate_simulation(doc, "P")
    assert_eq(issues.map(issue => (issue.element_id, issue.message)), [
      (Some("Data"), "Unsupported execution semantics for bpmn:DataObject"),
    ])
  }

  let wrapped = approval_with_data
    .replace(old="<process id=", new="<ext:wrapper><process id=")
    .replace(old="</process>", new="</process></ext:wrapper>")
  let (doc, _) = parse(wrapped)
  assert_eq(validate_simulation(doc, "P").map(issue => issue.element_id), [
    Some("Data"),
    Some("Form"),
  ])

  let metadata = wrapped
    .replace(old="<ext:wrapper>", new="<extensionElements><ext:wrapper>")
    .replace(old="</ext:wrapper>", new="</ext:wrapper></extensionElements>")
  let (doc, _) = parse(metadata)
  assert_eq(validate_simulation(doc, "P").map(issue => issue.code), [
    "invalid-process",
  ])
}

///|
test "passive BPMN data are skipped inside a genuine subprocess only" {
  let inner =
    #|<startEvent id="InnerStart"/><endEvent id="InnerEnd"/>
    #|<sequenceFlow id="InnerFlow" sourceRef="InnerStart" targetRef="InnerEnd"/>
    #|<dataObject id="InnerData"/>
  let nested = approval_with_data
    .replace(old="<userTask id=\"T\">", new="<subProcess id=\"T\">")
    .replace(
      old="<ioSpecification><dataInput id=\"Input\"/><inputSet><dataInputRefs>Input</dataInputRefs></inputSet><outputSet/></ioSpecification>",
      new=inner,
    )
    .replace(
      old="<dataInputAssociation id=\"Read\"><sourceRef>Form</sourceRef><targetRef>Input</targetRef></dataInputAssociation>",
      new="",
    )
    .replace(old="</userTask>", new="</subProcess>")
  let (doc, _) = parse(nested)
  assert_eq(validate_simulation(doc, "P").length(), 0)
  let (doc, _) = parse(
    nested
    .replace(
      old="<subProcess id=",
      new="<ext:subProcess xsi:type=\"b:tSubProcess\" id=",
    )
    .replace(old="</subProcess>", new="</ext:subProcess>"),
  )
  assert_eq(validate_simulation(doc, "P").map(issue => issue.element_id), [
    Some("InnerData"),
  ])
}

///|
test "passive BPMN data exemption does not hide custom types or unsupported execution" {
  let descriptor = @json.parse(
    (
      #|{"name":"Foreign","prefix":"bpmn","uri":"urn:extension","xml":{"tagAlias":"lowerCase","typePrefix":"t"},"types":[{"name":"DataObject","superClass":["bpmn:FlowElement"]}]}
    ),
  )
  let (doc, _) = parse(approval_with_data, extensions=[descriptor])
  assert_eq(
    validate_simulation(doc, "P").map(issue => (issue.element_id, issue.message)),
    [(Some("Data"), "Unsupported execution semantics for bpmn:DataObject")],
  )

  let (doc, _) = parse(
    approval_with_data
    .replace(old="<userTask id=", new="<callActivity id=")
    .replace(old="</userTask>", new="</callActivity>"),
  )
  assert_eq(
    validate_simulation(doc, "P").map(issue => (issue.element_id, issue.message)),
    [(Some("T"), "Unsupported execution semantics for bpmn:CallActivity")],
  )

  let (doc, _) = parse(
    approval_with_data.replace(
      old="</process>",
      new="<dataStoreReference id=\"Store\"/></process>",
    ),
  )
  assert_eq(
    validate_simulation(doc, "P").map(issue => (issue.element_id, issue.message)),
    [
      (
        Some("Store"),
        "Unsupported execution semantics for bpmn:DataStoreReference",
      ),
    ],
  )
}
