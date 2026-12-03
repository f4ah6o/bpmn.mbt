///|
let gateway_default_fixture : String =
  #|<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:local="urn:gateway" xmlns:ext="urn:external" targetNamespace="urn:gateway">
  #|  <bpmn:process id="Process">
  #|    <bpmn:subProcess id="Nested">
  #|      <!-- retain this content -->
  #|      <bpmn:exclusiveGateway id="Decision" default="local:Old" ext:default="keep"/>
  #|      <bpmn:task id="Review"/>
  #|      <bpmn:task id="Return"/>
  #|      <bpmn:sequenceFlow id="Old" sourceRef="local:Decision" targetRef="local:Return"/>
  #|      <bpmn:sequenceFlow id="Next" name="Review" sourceRef="local:Decision" targetRef="local:Review"/>
  #|      <bpmn:sequenceFlow id="Incoming" sourceRef="Review" targetRef="Decision"/>
  #|      <bpmn:sequenceFlow id="Conditioned" sourceRef="Decision" targetRef="Return"><bpmn:conditionExpression/></bpmn:sequenceFlow>
  #|      <bpmn:sequenceFlow id="External" sourceRef="Decision" targetRef="ext:Review"/>
  #|      <bpmn:sequenceFlow id="CrossScope" sourceRef="Decision" targetRef="Outside"/>
  #|      <bpmn:sequenceFlow id="WrongParent" sourceRef="Decision" targetRef="Process"/>
  #|    </bpmn:subProcess>
  #|    <bpmn:task id="Outside"/>
  #|    <bpmn:sequenceFlow id="OutOfScope" sourceRef="Decision" targetRef="Review"/>
  #|  </bpmn:process>
  #|</bpmn:definitions>

///|
test "gateway default sets and clears a resolved flow inside a subprocess" {
  let editor = Editor::new(parse(gateway_default_fixture).0)
  let before = stringify(editor.document())
  guard editor.gateway_default_options("Decision") is Some(options) else {
    fail("expected a scoped gateway")
  }
  assert_eq(options.reference, Some("local:Old"))
  assert_eq(options.current.map(flow => flow.id), Some("Old"))
  assert_eq(options.alternatives.map(flow => flow.id), ["Next"])
  ignore(editor.apply(SetGatewayDefault(id="Decision", flow_id=Some("Next"))))
  let changed = stringify(editor.document())
  assert_eq(
    changed,
    before.replace(old="default=\"local:Old\"", new="default=\"Next\""),
  )
  assert_true(editor.undo())
  assert_eq(stringify(editor.document()), before)
  assert_true(editor.redo())
  assert_eq(stringify(editor.document()), changed)
  ignore(editor.apply(SetGatewayDefault(id="Decision", flow_id=None)))
  assert_eq(
    stringify(editor.document()),
    before.replace(old=" default=\"local:Old\"", new=""),
  )
}

///|
test "gateway default fails atomically with redo available" {
  let before = gateway_default_fixture
    .replace(
      old="<!-- retain this content -->",
      new="<bpmn:task id=\"Duplicate\"/><bpmn:task id=\"Duplicate\"/>",
    )
    .replace(
      old="</bpmn:process>",
      new="<bpmn:sequenceFlow id=\"Next\" sourceRef=\"Decision\" targetRef=\"Review\"/></bpmn:process>",
    )
  let editor = Editor::new(parse(before).0)
  let original = stringify(editor.document())
  ignore(editor.apply(SetGatewayDefault(id="Decision", flow_id=None)))
  assert_true(editor.undo())
  let cases : Array[(Command, String)] = [
    (
      SetGatewayDefault(id="Decision", flow_id=Some("Old")),
      "unchanged-default-flow",
    ),
    (
      SetGatewayDefault(id="Decision", flow_id=Some("Conditioned")),
      "conditioned-default-flow",
    ),
    (
      SetGatewayDefault(id="Decision", flow_id=Some("Incoming")),
      "invalid-default-flow",
    ),
    (
      SetGatewayDefault(id="Decision", flow_id=Some("External")),
      "invalid-default-flow",
    ),
    (
      SetGatewayDefault(id="Decision", flow_id=Some("CrossScope")),
      "invalid-default-flow",
    ),
    (
      SetGatewayDefault(id="Decision", flow_id=Some("OutOfScope")),
      "invalid-default-flow",
    ),
    (SetGatewayDefault(id="Decision", flow_id=Some("Next")), "duplicate-id"),
    (SetGatewayDefault(id="Duplicate", flow_id=None), "duplicate-id"),
    (SetGatewayDefault(id="Review", flow_id=None), "invalid-default-gateway"),
    (
      SetProperty(id="Decision", property="default", value="Next"),
      "unsupported-property",
    ),
  ]
  for entry in cases {
    let (command, expected) = entry
    let code = try {
      ignore(editor.apply_batch([SetName("Review", "Changed"), command]))
      ""
    } catch {
      @model.Failure::Failure(diagnostic) => diagnostic.code
    }
    assert_eq(code, expected)
    assert_eq(stringify(editor.document()), original)
    assert_false(editor.can_undo())
    assert_true(editor.can_redo())
  }
  assert_true(editor.redo())
  let cleared = stringify(editor.document())
  let code = try {
    ignore(editor.apply(SetGatewayDefault(id="Decision", flow_id=None)))
    ""
  } catch {
    @model.Failure::Failure(diagnostic) => diagnostic.code
  }
  assert_eq(code, "unchanged-default-flow")
  assert_eq(stringify(editor.document()), cleared)
  assert_true(editor.undo())
  assert_eq(stringify(editor.document()), original)
}

///|
test "default flow condition edits preserve XML and history on failure" {
  let source = gateway_default_fixture
    .replace(old="local:Old", new=" &#9;local:Old&#13; ")
    .replace(old="local:Decision", new=" &#10;local:Decision ")
    .replace(old="local:Return", new=" local:Return&#9; ")
  let fallback = "<bpmn:sequenceFlow id=\"Old\" sourceRef=\" &#10;local:Decision \" targetRef=\" local:Return&#9; \""
  let plain = "<bpmn:conditionExpression>imported</bpmn:conditionExpression>"
  let decorated = "<bpmn:conditionExpression language=\"urn:example\"><![CDATA[imported]]><!--keep--></bpmn:conditionExpression>"
  for expression in ["", plain, decorated, plain + plain] {
    let xml = if expression == "" {
      source
    } else {
      source.replace(
        old=fallback + "/>",
        new=fallback + ">" + expression + "</bpmn:sequenceFlow>",
      )
    }
    let editor = Editor::new(parse(xml).0)
    let before = stringify(editor.document())
    ignore(editor.apply(SetName("Review", "Changed")))
    assert_true(editor.undo())
    let edit = SetProperty(
      id="Old",
      property="conditionExpression",
      value="new expression",
    )
    let code = try {
      ignore(editor.apply_batch([SetName("Review", "Changed"), edit]))
      ""
    } catch {
      @model.Failure::Failure(diagnostic) => diagnostic.code
    }
    assert_eq(
      code,
      if expression == plain + plain {
        "ambiguous-condition"
      } else {
        "conditioned-default-flow"
      },
    )
    assert_eq(stringify(editor.document()), before)
    assert_false(editor.can_undo())
    assert_true(editor.can_redo())
    if expression == plain || expression == decorated {
      ignore(
        editor.apply(
          SetProperty(
            id="Old",
            property="conditionExpression",
            value="imported",
          ),
        ),
      )
      assert_eq(stringify(editor.document()), before)
      assert_true(editor.undo())
    }
    if expression == plain {
      ignore(
        editor.apply(
          SetProperty(id="Old", property="conditionExpression", value=""),
        ),
      )
      assert_eq(stringify(editor.document()), source)
      assert_true(editor.undo())
      assert_eq(stringify(editor.document()), before)
    }
    if expression != plain + plain {
      ignore(
        editor.apply_batch([
          SetGatewayDefault(id="Decision", flow_id=Some("Next")),
          edit,
        ]),
      )
      assert_eq(
        properties(editor.document(), "Old")
        .iter()
        .find_first(field => field.key == "conditionExpression")
        .map(field => field.value),
        Some("new expression"),
      )
      assert_true(editor.undo())
      assert_eq(stringify(editor.document()), before)
    }
  }
}

///|
test "foreign and ambiguous defaults do not restrict condition edits" {
  for
    source in [
      gateway_default_fixture.replace(
        old="default=\"local:Old\"",
        new="default=\"ext:Old\"",
      ),
      gateway_default_fixture.replace(
        old="default=\"local:Old\"",
        new="default=\"local:Old\" bpmn:default=\"Next\"",
      ),
      gateway_default_fixture.replace(
        old="<bpmn:task id=\"Review\"/>",
        new="<bpmn:task id=\"Review\"/><bpmn:exclusiveGateway id=\"Decision\"/>",
      ),
    ] {
    let editor = Editor::new(parse(source).0)
    let original = stringify(editor.document())
    ignore(
      editor.apply(
        SetProperty(id="Old", property="conditionExpression", value="allowed"),
      ),
    )
    assert_true(
      stringify(editor.document()).contains(
        ">allowed</bpmn:conditionExpression>",
      ),
    )
    assert_true(editor.undo())
    assert_eq(stringify(editor.document()), original)
  }
}
