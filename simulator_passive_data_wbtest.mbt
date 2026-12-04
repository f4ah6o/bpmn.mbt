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
let padded_data_object = " &#9;b:tDataObject&#10;&#13; "

///|
let padded_data_reference = " &#9;tDataObjectReference&#10;&#13; "

///|
fn approval_with_generic_data(
  object : Bool,
  reference : Bool,
  padded~ : Bool = true,
) -> String {
  let object_type = if padded { padded_data_object } else { "b:tDataObject" }
  let reference_type = if padded {
    padded_data_reference
  } else {
    "tDataObjectReference"
  }
  let xml = if object {
    approval_with_data.replace(
      old="<dataObject id=",
      new="<b:flowElement xsi:type=\"\{object_type}\" id=",
    )
  } else {
    approval_with_data
  }
  if reference {
    xml.replace(
      old="<dataObjectReference id=",
      new="<flowElement xsi:type=\"\{reference_type}\" id=",
    )
  } else {
    xml
  }
}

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
      approval_with_data
      .replace(
        old="<dataObject id=",
        new="<b:flowElement xsi:type=\"b:tDataObject\" id=",
      )
      .replace(
        old="<dataObjectReference id=",
        new="<b:flowElement xsi:type=\"b:tDataObjectReference\" id=",
      ),
      approval_with_data.replace(
        old="<dataObject id=",
        new="<b:dataObject xsi:type=\"\{padded_data_object}\" id=",
      ),
      approval_with_generic_data(true, false),
      approval_with_generic_data(false, true),
      approval_with_generic_data(true, true),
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
test "padded generic data preserve the indexed kind and lexical type values" {
  let (doc, _) = parse(approval_with_generic_data(true, true))
  let before = stringify(doc)
  for
    (id, value) in [
      ("Data", padded_data_object),
      ("Form", padded_data_reference),
    ] {
    assert_eq(doc.lookup(id).unwrap().kind, "bpmn:FlowElement")
    assert_true(before.contains("xsi:type=\"\{value}\""))
  }
  let sim = Simulator::new(doc, "P")
  for _ in 0..<4 {
    let _ = sim.step()
  }
  assert_eq(stringify(doc), before)
}

///|
test "passive BPMN data reject duplicate IDs in the execution scope and document" {
  for
    (object, reference, xml) in [
      ("<dataObject", "<dataObjectReference", approval_with_data),
      (
        "<b:flowElement xsi:type=\"\{padded_data_object}\"",
        "<flowElement xsi:type=\"\{padded_data_reference}\"",
        approval_with_generic_data(true, true),
      ),
    ] {
    for
      (id, addition, count) in [
        ("Data", "\{object} id=\"Data\"/></process>", 2),
        (
          "Form",
          "\{reference} id=\"Form\" dataObjectRef=\"Data\"/></process>",
          2,
        ),
        ("T", "\{object} id=\"T\"/></process>", 2),
        (
          "Data", "</process><process id=\"Other\"><task id=\"Data\"/></process>",
          1,
        ),
      ] {
      let (doc, diagnostics) = parse(
        xml.replace(old="</process>", new=addition),
      )
      assert_eq(
        diagnostics.filter_map(issue => {
          if issue.code == "duplicate-id" {
            issue.element_id
          } else {
            None
          }
        }),
        [id],
      )
      let before = stringify(doc)
      assert_eq(
        validate_simulation(doc, "P").map(issue => {
          (issue.code, issue.element_id, issue.message, issue.severity)
        }),
        Array::make(
          count,
          (
            "simulation-unsupported",
            Some(id),
            "Simulation requires an unambiguous element ID",
            "error",
          ),
        ),
      )
      let result = Ok(Simulator::new(doc, "P")) catch { error => Err(error) }
      assert_true(result is Err(_))
      assert_eq(stringify(doc), before)
    }
  }
}

///|
test "unreferenced anonymous passive BPMN data allow execution" {
  for
    artifacts in [
      "<dataObject/><dataObjectReference dataObjectRef=\"Data\"/>",
      "<b:flowElement xsi:type=\"\{padded_data_object}\"/><flowElement xsi:type=\"\{padded_data_reference}\" dataObjectRef=\"Data\"/>",
    ] {
    let (doc, diagnostics) = parse(
      approval_with_data.replace(old="</process>", new=artifacts + "</process>"),
    )
    assert_eq(diagnostics.length(), 0)
    let before = stringify(doc)
    assert_eq(validate_simulation(doc, "P").length(), 0)
    let sim = Simulator::new(doc, "P")
    assert_eq(sim.state().tokens.map(token => token.at), ["S"])
    for at in ["T", "E"] {
      assert_eq(sim.step().tokens.map(token => token.at), [at])
    }
    let finished = sim.step()
    assert_eq(finished.tokens.length(), 0)
    assert_eq(finished.diagnostics.length(), 0)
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
      for source in [approval_with_data, approval_with_generic_data(true, true)] {
        let xml = source.replace(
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
}

///|
test "padded generic data require an explicit scoped standard concrete type" {
  let descriptor = @json.parse(
    (
      #|{"name":"Foreign","prefix":"ext","uri":"urn:extension","xml":{"tagAlias":"lowerCase","typePrefix":"t"},"types":[{"name":"DataObject","superClass":["bpmn:FlowElement"]}]}
    ),
  )
  for
    (replacement, kind) in [
      (
        "<b:flowElement xsi:type=\"ext:tDataObject\" id=\"Data\"/>", "ext:DataObject",
      ),
      (
        "<b:flowElement xsi:type=\" &#9;ext:tDataObject&#10;&#13; \" id=\"Data\"/>",
        "bpmn:FlowElement",
      ),
      (
        "<flowElement xmlns:b=\"urn:extension\" xsi:type=\"\{padded_data_object}\" id=\"Data\"/>",
        "bpmn:FlowElement",
      ),
      (
        "<b:flowElement xmlns=\"\" xsi:type=\" &#9;tDataObject&#10;&#13; \" id=\"Data\"/>",
        "bpmn:FlowElement",
      ),
      (
        "<b:flowElement xsi:type=\" &#9;missing:tDataObject&#10;&#13; \" id=\"Data\"/>",
        "bpmn:FlowElement",
      ),
      (
        "<b:flowElement xsi:type=\" &#9;b:tDataStoreReference&#10;&#13; \" id=\"Data\"/>",
        "bpmn:FlowElement",
      ),
      (
        "<b:flowElement xsi:type=\" &#9;b:DataObject&#10;&#13; \" id=\"Data\"/>",
        "bpmn:FlowElement",
      ),
      (
        "<b:flowElement xsi:type=\"&#160;b:tDataObject&#160;\" id=\"Data\"/>", "bpmn:FlowElement",
      ),
      (
        "<b:flowElement xsi:nil=\"false\" xsi:type=\"\{padded_data_object}\" id=\"Data\"/>",
        "bpmn:FlowElement",
      ),
      (
        "<b:flowElement ext:type=\"\{padded_data_object}\" id=\"Data\"/>",
        "bpmn:FlowElement",
      ),
      (
        "<ext:flowElement xsi:type=\"b:tDataObject\" id=\"Data\"/>", "bpmn:DataObject",
      ),
    ] {
    let (doc, _) = parse(
      approval_with_data.replace(
        old="<dataObject id=\"Data\"/>",
        new=replacement,
      ),
      extensions=[descriptor],
    )
    assert_eq(
      validate_simulation(doc, "P").map(issue => {
        (issue.element_id, issue.message)
      }),
      [(Some("Data"), "Unsupported execution semantics for " + kind)],
    )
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
  let (doc, _) = parse(approval_with_generic_data(true, false), extensions=[
    descriptor,
  ])
  assert_eq(
    validate_simulation(doc, "P").map(issue => (issue.element_id, issue.message)),
    [(Some("Data"), "Unsupported execution semantics for bpmn:FlowElement")],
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

///|
test "generic passive BPMN data require the standard flowElement declaration" {
  let replaced_head = @json.parse(
    (
      #|{"name":"Foreign","prefix":"bpmn","uri":"urn:extension","xml":{"tagAlias":"lowerCase","typePrefix":"t"},"types":[{"name":"FlowElement","superClass":["bpmn:BaseElement"]}]}
    ),
  )
  for padded in [false, true] {
    let xml = approval_with_generic_data(true, true, padded~)
    let (standard, diagnostics) = parse(xml)
    assert_eq(diagnostics.length(), 0)
    assert_eq(validate_simulation(standard, "P").length(), 0)
    let (doc, diagnostics) = parse(xml, extensions=[replaced_head])
    assert_eq(diagnostics.length(), 0)
    let before = stringify(doc)
    let expected = []
    for
      (id, concrete) in [
        ("Data", "bpmn:DataObject"),
        ("Form", "bpmn:DataObjectReference"),
      ] {
      let kind = if padded { "bpmn:FlowElement" } else { concrete }
      assert_eq(doc.lookup(id).unwrap().kind, kind)
      expected.push(
        (
          "simulation-unsupported",
          Some(id),
          "Unsupported execution semantics for " + kind,
        ),
      )
    }
    assert_eq(
      validate_simulation(doc, "P").map(issue => {
        (issue.code, issue.element_id, issue.message)
      }),
      expected,
    )
    let result = Ok(Simulator::new(doc, "P")) catch { error => Err(error) }
    assert_true(result is Err(_))
    assert_eq(stringify(doc), before)
  }
  for
    xml in [
      approval_with_data,
      approval_with_data
      .replace(
        old="<dataObject id=",
        new="<dataObject xsi:type=\"b:tDataObject\" id=",
      )
      .replace(
        old="<dataObjectReference id=",
        new="<dataObjectReference xsi:type=\"tDataObjectReference\" id=",
      ),
    ] {
    let (doc, diagnostics) = parse(xml, extensions=[replaced_head])
    assert_eq(diagnostics.length(), 0)
    assert_eq(validate_simulation(doc, "P").length(), 0)
  }
}
