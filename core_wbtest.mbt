///|
let workflow : String =
  #|<b:definitions xmlns:b="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:custom="urn:custom" id="D" targetNamespace="urn:demo">
  #|<b:process id="P" isExecutable="true">
  #|<b:startEvent id="S" name="Start"><b:outgoing>F1</b:outgoing></b:startEvent>
  #|<b:serviceTask id="T" name="Review" custom:unknown="keep"><b:extensionElements><custom:data>before<inner xmlns="urn:inner"><![CDATA[<preserved>]]></inner>after</custom:data></b:extensionElements><b:incoming>F1</b:incoming><b:outgoing>F2</b:outgoing></b:serviceTask>
  #|<b:endEvent id="E" name="End"><b:incoming>F2</b:incoming></b:endEvent>
  #|<b:sequenceFlow id="F1" sourceRef="S" targetRef="T"/>
  #|<b:sequenceFlow id="F2" sourceRef="T" targetRef="E"/>
  #|</b:process>
  #|</b:definitions>

///|
test "schema reads inheritance, defaults, xsi:type and vendor descriptors" {
  let xml = workflow.replace(
    old="<b:sequenceFlow id=\"F1\" sourceRef=\"S\" targetRef=\"T\"/>",
    new="<b:sequenceFlow id=\"F1\" sourceRef=\"S\" targetRef=\"T\"><b:conditionExpression xmlns:i=\"http://www.w3.org/2001/XMLSchema-instance\" i:type=\"b:tFormalExpression\">x</b:conditionExpression></b:sequenceFlow>",
  )
  let (doc, diagnostics) = parse(xml)
  assert_true(diagnostics.is_empty())
  assert_true(doc.bpmn_activity("T") is Some(_))
  assert_true(doc.bpmn_task("T") is Some(_))
  assert_true(doc.bpmn_end_event("T") is None)
  let task = doc.lookup("T").unwrap()
  assert_eq(
    doc.attribute(task, "isForCompensation"),
    Some(Json::boolean(false)),
  )
  assert_true(
    doc.entries.any(fn(e) {
      e.kind == "bpmn:FormalExpression" && e.property == "conditionExpression"
    }),
  )
}

///|
test "known references follow atomic ID edits while mixed XML survives" {
  let (doc, _) = parse(workflow)
  let (laid_out, _) = layout(doc)
  let before = stringify(laid_out)
  let collision = Ok(laid_out.rename_id("T", "E")) catch { e => Err(e) }
  assert_true(collision is Err(_))
  assert_eq(stringify(laid_out), before)
  laid_out.rename_id("T", "T2")
  let xml = stringify(laid_out)
  assert_true(xml.contains("targetRef=\"T2\""))
  assert_true(xml.contains("sourceRef=\"T2\""))
  assert_true(xml.contains("bpmnElement=\"T2\""))
  assert_true(
    xml.contains(
      "before<inner xmlns=\"urn:inner\"><![CDATA[<preserved>]]></inner>after",
    ),
  )
  assert_true(xml.contains("custom:unknown=\"keep\""))
  assert_true(parse(xml).1.is_empty())
}

///|
test "a per-document descriptor adds typed extensions and references" {
  let schema = @json.parse(
    (
      #|{"name":"Custom","uri":"urn:custom","prefix":"custom","xml":{"tagAlias":"lowerCase"},"types":[{"name":"Tracking","superClass":["Element"],"properties":[{"name":"target","type":"bpmn:BaseElement","isAttr":true,"isReference":true}]}]}
    ),
  )
  let xml = workflow.replace(
    old="<custom:data>",
    new="<custom:tracking target=\"T\"/><custom:data>",
  )
  let (doc, issues) = parse(xml, extensions=[schema])
  assert_true(issues.is_empty())
  assert_true(
    doc
    .references()
    .any(fn(r) {
      r.owner.kind == "custom:Tracking" &&
      r.target.bind(fn(e) { e.id() }) == Some("T")
    }),
  )
  doc.rename_id("T", "Renamed")
  assert_true(stringify(doc).contains("target=\"Renamed\""))
  assert_true(
    !parse(xml).0.references().any(fn(r) { r.owner.kind == "custom:Tracking" }),
  )
}

///|
test "malformed XML and DTD report locations" {
  for
    xml in [
      "<!DOCTYPE definitions><definitions/>", "<definitions xmlns=\"http://www.omg.org/spec/BPMN/20100524/MODEL\">\n  <broken></definitions>",
    ] {
    let result = Ok(parse(xml)) catch { e => Err(e) }
    guard result is Err(@model.Failure::Failure(issue)) else {
      fail("Expected an XML error")
    }
    assert_eq(issue.code, "invalid-xml")
    assert_true(issue.line is Some(_))
    assert_true(issue.column is Some(_))
  }
}

///|
test "layout is deterministic, retains authored DI and renders symbols" {
  let (doc, _) = parse(workflow)
  let (first, issues) = layout(doc)
  let (second, _) = layout(doc)
  assert_true(issues.is_empty())
  assert_eq(stringify(first), stringify(second))
  assert_true(diagram_ids(doc).is_empty())
  assert_eq(stringify(first), stringify(layout(first).0))
  let drawing = draw(first)
  assert_eq(drawing.shapes.length(), 3)
  assert_eq(drawing.edges.length(), 2)
  assert_true(drawing.edges.all(fn(e) { e.points.length() >= 2 }))
  assert_true(drawing_svg(drawing).contains("data-element=\"T\""))
  assert_true(render_svg(first).contains("<ellipse"))
  assert_true(lint(first).is_empty())
}

///|
test "editor transactions restore exact XML and delete dependent edges" {
  let (doc, _) = parse(workflow)
  let original = layout(doc).0
  let editor = Editor::new(original)
  let before = stringify(original)
  let invalid = Ok(
    editor.apply(
      Connect(id="Illegal", source="E", target="S", type_name="SequenceFlow"),
    ),
  ) catch {
    e => Err(e)
  }
  assert_true(invalid is Err(_))
  assert_true(!editor.can_undo())
  assert_eq(stringify(editor.document()), before)
  let first = draw(original).shapes[1]
  ignore(
    editor.apply(Move(id="T", x=first.bounds.x + 10.0, y=first.bounds.y + 36.0)),
  )
  let moved = stringify(editor.document())
  assert_eq(diff(original, editor.document()).semantic.length(), 0)
  assert_true(diff(original, editor.document()).geometry.length() > 0)
  assert_true(editor.undo())
  assert_eq(stringify(editor.document()), before)
  assert_true(editor.redo())
  assert_eq(stringify(editor.document()), moved)
  assert_true(editor.undo())
  ignore(editor.apply(Delete("T")))
  assert_true(!editor.can_redo())
  for id in ["T", "F1", "F2", "T_di", "F1_di", "F2_di"] {
    assert_true(editor.document().lookup(id) is None)
  }
  assert_true(editor.document().diagnostics.is_empty())
  assert_true(editor.undo())
  assert_eq(stringify(editor.document()), before)
}

///|
test "template edits are reversible and preserve unknown XML content" {
  let (doc, _) = parse(workflow)
  let template = @json.parse(
    (
      #|{"id":"test","name":"Test","version":1,"appliesTo":["bpmn:ServiceTask"],"properties":[{"type":"Hidden","value":"work","binding":{"type":"zeebe:taskDefinition","name":"type"}}]}
    ),
  )
  let editor = Editor::new(doc)
  let before = stringify(doc)
  assert_true(validate_template(template).is_empty())
  ignore(editor.apply(ApplyTemplate(id="T", template~, previous=None)))
  let xml = stringify(editor.document())
  assert_true(xml.contains("zeebe:taskDefinition"))
  assert_true(xml.contains("custom:unknown=\"keep\""))
  assert_true(xml.contains("<![CDATA[<preserved>]]>"))
  assert_true(editor.undo())
  assert_eq(stringify(editor.document()), before)
}

///|
test "simulation traces tokens independently from model edits" {
  let (doc, _) = parse(workflow)
  let before = stringify(doc)
  let simulator = Simulator::new(doc, "P")
  assert_eq(simulator.step().tokens[0].at, "T")
  assert_eq(simulator.step().tokens[0].at, "E")
  assert_true(simulator.step().tokens.is_empty())
  assert_eq(simulator.reset().tokens[0].at, "S")
  assert_eq(stringify(doc), before)
}

///|
let subprocess_di : String =
  #|<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:ext="urn:metadata" targetNamespace="urn:simulation">
  #|<bpmn:process id="P">
  #|<bpmn:extensionElements><ext:meta>
  #|<d:BPMNShape bpmnElement="Sub" isExpanded="true"><dc:Bounds x="0" y="0" width="80" height="60"/></d:BPMNShape>
  #|</ext:meta></bpmn:extensionElements>
  #|<bpmn:startEvent id="S"/>
  #|<bpmn:subProcess id="Sub">
  #|<bpmn:startEvent id="SubStart"/><bpmn:endEvent id="SubEnd"/>
  #|<bpmn:sequenceFlow id="Within" sourceRef="SubStart" targetRef="SubEnd"/>
  #|</bpmn:subProcess>
  #|<bpmn:endEvent id="E"/>
  #|<bpmn:sequenceFlow id="Enter" sourceRef="S" targetRef="Sub"/>
  #|<bpmn:sequenceFlow id="Leave" sourceRef="Sub" targetRef="E"/>
  #|</bpmn:process>
  #|<d:BPMNDiagram><d:BPMNPlane bpmnElement="P">
  #|<d:BPMNShape bpmnElement="Sub" isExpanded="false"><dc:Bounds x="100" y="0" width="180" height="120"/></d:BPMNShape>
  #|</d:BPMNPlane></d:BPMNDiagram>
  #|</bpmn:definitions>

///|
test "simulator reads subprocess expansion from genuine DI" {
  let xml = subprocess_di
  let (doc, _) = parse(xml)
  let issues = validate_simulation(doc, "P")
  assert_eq(issues.map(d => (d.code, d.element_id)), [
    ("simulation-unsupported", Some("Sub")),
  ])
  let result = Ok(Simulator::new(doc, "P")) catch { e => Err(e) }
  assert_true(result is Err(_))

  fn with_competing_view(attribute : String) -> String {
    let competing =
      $|<d:BPMNDiagram><d:BPMNPlane bpmnElement="P">
      $|<d:BPMNShape xmlns:i="http://www.w3.org/2001/XMLSchema-instance" \{attribute} bpmnElement="Sub" isExpanded="true"><dc:Bounds x="100" y="0" width="180" height="120"/></d:BPMNShape>
      $|</d:BPMNPlane></d:BPMNDiagram>
    xml.replace(
      old="</bpmn:definitions>",
      new=competing + "</bpmn:definitions>",
    )
  }
  for
    attribute in [
      "i:type=\"ext:NotShape\"", "i:nil=\"true\"", "i:nil=\"false\"",
    ] {
    let (collapsed, _) = parse(with_competing_view(attribute))
    assert_eq(
      validate_simulation(collapsed, "P").map(d => (d.code, d.element_id)),
      [("simulation-unsupported", Some("Sub"))],
    )
    assert_true(stringify(collapsed).contains(attribute))
  }
  let (typed, _) = parse(with_competing_view("i:type=\"d:BPMNShape\""))
  assert_true(validate_simulation(typed, "P").is_empty())

  let (expanded, _) = parse(
    xml.replace(old="isExpanded=\"false\"", new="isExpanded=\"true\""),
  )
  assert_true(validate_simulation(expanded, "P").is_empty())
  let simulator = Simulator::new(expanded, "P")
  for at in ["Sub", "SubStart", "SubEnd", "E"] {
    assert_eq(simulator.step().tokens.map(token => token.at), [at])
  }
  assert_true(simulator.step().tokens.is_empty())
}

///|
test "simulator resolves a space-padded reference to collapsed subprocess DI" {
  let xml = subprocess_di
    .replace(old="isExpanded=\"true\"", new="isExpanded=\"false\"")
    .replace(
      old="bpmnElement=\"Sub\" isExpanded=\"false\"><dc:Bounds x=\"100\"",
      new="xmlns:local=\"urn:simulation\" bpmnElement=\"local:Sub \" isExpanded=\"false\"><dc:Bounds x=\"100\"",
    )
  let (doc, _) = parse(xml)
  assert_eq(validate_simulation(doc, "P").map(d => (d.code, d.element_id)), [
    ("simulation-unsupported", Some("Sub")),
  ])
}

///|
test "simulator accepts a space-padded true on genuine subprocess DI" {
  let (doc, _) = parse(
    subprocess_di.replace(
      old="isExpanded=\"false\"",
      new="isExpanded=\" true \"",
    ),
  )
  assert_true(validate_simulation(doc, "P").is_empty())
  let simulator = Simulator::new(doc, "P")
  for at in ["Sub", "SubStart", "SubEnd", "E"] {
    assert_eq(simulator.step().tokens.map(token => token.at), [at])
  }
  assert_true(simulator.step().tokens.is_empty())
}

///|
test "regenerating one root keeps other authored diagrams" {
  let xml = workflow.replace(
    old="</b:definitions>",
    new="<b:process id=\"P2\"><b:task id=\"Other\"/></b:process></b:definitions>",
  )
  let authored = layout(parse(xml).0).0
  let editor = Editor::new(authored)
  let shape = draw(authored, diagram_id="P2_diagram").shapes[0]
  ignore(
    editor.apply(
      Move(id="Other", x=shape.bounds.x + 60.0, y=shape.bounds.y + 40.0),
      diagram_id="P2_diagram",
    ),
  )
  let before = editor.document()
  assert_eq(stringify(layout(before).0), stringify(before))
  let changed = layout(before, options={ root_id: Some("P"), regenerate: true, }).0
  assert_true(
    draw(changed, diagram_id="P2_diagram").shapes[0].bounds ==
    draw(before, diagram_id="P2_diagram").shapes[0].bounds,
  )
  assert_eq(diff(before, changed).semantic.length(), 0)
}

///|
test "known QName references compare as BPMN IDs" {
  let first = parse(workflow).0
  let alternative = workflow
    .replace(
      old="targetNamespace=\"urn:demo\"",
      new="xmlns:q=\"urn:demo\" targetNamespace=\"urn:demo\"",
    )
    .replace(old="targetRef=\"T\"", new="targetRef=\"q:T\"")
    .replace(
      old="<b:incoming>F1</b:incoming>",
      new="<b:incoming xmlns:r=\"urn:demo\">r:F1</b:incoming>",
    )
  let second = parse(alternative).0
  assert_true(second.diagnostics.is_empty())
  assert_eq(diff(first, second).semantic.length(), 0)
  second.rename_id("F1", "Incoming")
  assert_true(stringify(second).contains("r:Incoming"))
}

///|
test "interoperable export can preserve documentation while normalizing flow references" {
  let documentation =
    #|<b:documentation><b:relationship xmlns:q="urn:demo" type="example"><b:source>q:S</b:source><b:target>q:T</b:target></b:relationship></b:documentation>
  let xml = workflow
    .replace(
      old="<b:process id=\"P\" isExecutable=\"true\">",
      new="<b:process id=\"P\" isExecutable=\"true\">" + documentation,
    )
    .replace(
      old="</b:startEvent>",
      new="<b:messageEventDefinition xmlns:q=\"urn:demo\" messageRef=\"q:Request\"/></b:startEvent>",
    )
    .replace(
      old="</b:definitions>",
      new="<b:message id=\"Request\"/></b:definitions>",
    )
    .replace(
      old="<b:incoming>F1</b:incoming>",
      new="<b:incoming xmlns:q=\"urn:demo\">q:F1</b:incoming>",
    )
  let doc = parse(xml).0
  let before = stringify(doc)
  let expected = before
    .replace(old="messageRef=\"q:Request\"", new="messageRef=\"Request\"")
    .replace(old=">q:F1<", new=">F1<")
  assert_true(before.contains(documentation))
  assert_true(before.contains("messageRef=\"q:Request\""))
  assert_true(before.contains(">q:F1<"))
  assert_eq(
    @model.stringify_interoperable_preserving_documentation(doc),
    expected,
  )
  assert_eq(
    stringify_interoperable(doc),
    expected.replace(old=">q:S<", new=">S<").replace(old=">q:T<", new=">T<"),
  )
  assert_eq(
    @model.stringify_clipboard_references(doc),
    expected.replace(old=">q:S<", new=">S<").replace(old=">q:T<", new=">T<"),
  )
  assert_eq(stringify(doc), before)
}

///|
test "editor snapshots stay independent of user documents and returned copies" {
  let original = parse(workflow).0
  let before = stringify(original)
  let editor = Editor::new(original)
  original.rename_id("T", "ChangedOutside")
  assert_eq(stringify(editor.document()), before)
  let exposed = editor.document()
  ignore(editor.apply(SetName("T", "Edited")))
  exposed.rename_id("T", "ChangedSnapshot")
  assert_true(editor.undo())
  assert_eq(stringify(editor.document()), before)
  assert_true(editor.redo())
  assert_true(editor.document().lookup("T") is Some(_))
}

///|
test "deleting a local flow preserves identically spelled foreign child QNames" {
  let xml = workflow.replace(
    old="<b:incoming>F1</b:incoming>",
    new="<b:incoming xmlns:q=\"urn:demo\">q:F1</b:incoming><b:incoming xmlns:q=\"urn:other\">q:F1</b:incoming>",
  )
  let editor = Editor::new(parse(xml).0)
  ignore(editor.apply(Delete("F1")))
  let refs = editor.document().references().filter(fn(r) { r.text == "q:F1" })
  assert_eq(refs.length(), 1)
  assert_true(refs[0].target is None)
}

///|
test "failed edit preserves redo and bounded history" {
  let editor = Editor::new(parse(workflow).0, history_limit=1)
  ignore(editor.apply(SetName("T", "first")))
  ignore(editor.apply(SetName("T", "second")))
  assert_true(editor.undo())
  let result = Ok(editor.apply(SetName("absent", "fail"))) catch { e => Err(e) }
  assert_true(result is Err(_))
  assert_false(editor.can_undo())
  assert_true(editor.redo())
  let disabled = Editor::new(parse(workflow).0, history_limit=0)
  ignore(disabled.apply(SetName("T", "first")))
  assert_false(disabled.can_undo())
}

///|
test "ordinary task boundary event is diagnosed before starting" {
  let xml = workflow.replace(
    old="</b:process>",
    new="<b:boundaryEvent id=\"Timeout\" attachedToRef=\"T\"><b:timerEventDefinition/></b:boundaryEvent></b:process>",
  )
  let doc = parse(xml).0
  assert_true(
    validate_simulation(doc, "P").any(fn(d) { d.element_id == Some("Timeout") }),
  )
  let result = Ok(Simulator::new(doc, "P")) catch { e => Err(e) }
  assert_true(result is Err(_))
}

///|
test "preflight and startup reject concrete and polymorphic loop characteristics" {
  for
    element in [
      "<b:standardLoopCharacteristics/>", "<b:multiInstanceLoopCharacteristics/>",
      "<b:loopCharacteristics i:type=\"b:tStandardLoopCharacteristics\"/>", "<b:loopCharacteristics i:type=\"b:tMultiInstanceLoopCharacteristics\"/>",
    ] {
    let xml = workflow
      .replace(old="</b:serviceTask>", new=element + "</b:serviceTask>")
      .replace(
        old="<b:definitions ",
        new="<b:definitions xmlns:i=\"http://www.w3.org/2001/XMLSchema-instance\" ",
      )
    let doc = parse(xml).0
    let issues = validate_simulation(doc, "P")
    assert_true(
      issues.any(fn(d) {
        d.code == "simulation-unsupported" && d.element_id == Some("T")
      }),
    )
    let rejected = try {
      ignore(Simulator::new(doc, "P"))
      false
    } catch {
      @model.Failure::Failure(d) =>
        d.code == "simulation-unsupported" && d.element_id == Some("T")
    }
    assert_true(rejected)
  }
}

///|
test "reconnect routes through a matching shape on the edge plane and restores exact history" {
  let diagram =
    #|<v:BPMNDiagram><v:BPMNPlane bpmnElement="P">
    #|<v:BPMNShape id="StartShape" bpmnElement="S"><dc:Bounds x="10" y="10" width="20" height="20"/></v:BPMNShape>
    #|<v:BPMNEdge id="WrongType" bpmnElement="E"/>
    #|<v:BPMNShape id="EndShape" bpmnElement="E"><dc:Bounds x="100" y="10" width="20" height="20"/></v:BPMNShape>
    #|<v:BPMNShape id="SecondEnd" bpmnElement="E"><dc:Bounds x="200" y="10" width="20" height="20"/></v:BPMNShape>
    #|<v:BPMNEdge id="Edge" bpmnElement="F1" sourceElement="q:StartShape" targetElement="INITIAL"/>
    #|</v:BPMNPlane></v:BPMNDiagram>
    #|<v:BPMNDiagram><v:BPMNPlane bpmnElement="P"><v:BPMNShape id="OtherPlane" bpmnElement="E"><dc:Bounds x="300" y="10" width="20" height="20"/></v:BPMNShape></v:BPMNPlane></v:BPMNDiagram>
  let base = workflow
    .replace(
      old="<b:definitions ",
      new="<b:definitions xmlns:v=\"http://www.omg.org/spec/BPMN/20100524/DI\" xmlns:dc=\"http://www.omg.org/spec/DD/20100524/DC\" xmlns:q=\"urn:demo\" ",
    )
    .replace(old="</b:definitions>", new=diagram + "</b:definitions>")
  for
    initial in [
      "Missing", "OtherPlane", "WrongType", "q:StartShape", "q:SecondEnd",
    ] {
    let doc = parse(base.replace(old="INITIAL", new=initial)).0
    let editor = Editor::new(doc)
    let before = stringify(doc)
    ignore(editor.apply(Reconnect(id="F1", source="S", target="E")))
    let repaired = editor.document()
    let edge = repaired.lookup("Edge").unwrap()
    assert_eq(edge.node.get("sourceElement"), Some("q:StartShape"))
    let second = initial == "q:SecondEnd"
    assert_eq(
      edge.node.get("targetElement"),
      Some(if second { "q:SecondEnd" } else { "EndShape" }),
    )
    let route = draw(repaired).edges
      .iter()
      .find_first(fn(e) { e.id == "F1" })
      .unwrap().points
    assert_eq(route[route.length() - 1].x, if second { 200.0 } else { 100.0 })
    let after = stringify(repaired)
    assert_true(editor.undo())
    assert_eq(stringify(editor.document()), before)
    assert_true(editor.redo())
    assert_eq(stringify(editor.document()), after)
  }
  let anonymous = Editor::new(
    parse(base.replace(old="id=\"EndShape\"", new="")).0,
  )
  ignore(anonymous.apply(Reconnect(id="F1", source="S", target="E")))
  assert_true(
    anonymous.document().lookup("Edge").unwrap().node.get("targetElement")
    is None,
  )
  let unavailable = Editor::new(parse(base).0)
  let before = stringify(unavailable.document())
  let rejected = try {
    ignore(unavailable.apply(Reconnect(id="F1", source="S", target="T")))
    false
  } catch {
    @model.Failure::Failure(d) => d.code == "missing-shape"
  }
  assert_true(rejected)
  assert_false(unavailable.can_undo())
  assert_eq(stringify(unavailable.document()), before)
}

///|
test "SVG wraps Japanese, authored shape and edge labels, and annotations" {
  let xml =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" targetNamespace="urn:labels">
    #|  <process id="P">
    #|    <task id="A" name="資料「確認」完了"/>
    #|    <task id="B"/>
    #|    <sequenceFlow id="F" sourceRef="A" targetRef="B" name="Review 承認&#10;&#10;通知"/>
    #|    <textAnnotation id="N"><text>がきく、けこ</text></textAnnotation>
    #|  </process>
    #|  <d:BPMNDiagram id="D"><d:BPMNPlane bpmnElement="P">
    #|    <d:BPMNShape bpmnElement="A"><dc:Bounds x="10" y="50" width="80" height="100"/><d:BPMNLabel labelStyle="Large"><dc:Bounds x="20" y="60" width="40" height="90"/></d:BPMNLabel></d:BPMNShape>
    #|    <d:BPMNShape bpmnElement="B"><dc:Bounds x="200" y="50" width="80" height="100"/></d:BPMNShape>
    #|    <d:BPMNShape bpmnElement="N"><dc:Bounds x="10" y="180" width="52" height="85"/></d:BPMNShape>
    #|    <d:BPMNEdge bpmnElement="F"><di:waypoint x="90" y="100"/><di:waypoint x="200" y="100"/><d:BPMNLabel><dc:Bounds x="110" y="40" width="38" height="75"/></d:BPMNLabel></d:BPMNEdge>
    #|  </d:BPMNPlane><d:BPMNLabelStyle id="Large"><dc:Font name="Example" size="20" isBold="true"/></d:BPMNLabelStyle></d:BPMNDiagram>
    #|</definitions>
  let svg = render_svg(parse(xml).0)
  assert_true(
    svg.contains(
      "<text x=\"40\" y=\"81\" text-anchor=\"middle\" fill=\"#17283a\" font-family=\"Example\" font-size=\"20\" font-weight=\"bold\"",
    ),
  )
  assert_true(
    svg.contains(
      ">資料</tspan><tspan x=\"40\" y=\"106\">「確</tspan><tspan x=\"40\" y=\"131\">認」</tspan>",
    ),
  )
  assert_true(
    svg.contains(
      ">Revie</tspan><tspan x=\"129\" y=\"68\">w 承認</tspan><tspan x=\"129\" y=\"83\"></tspan><tspan x=\"129\" y=\"98\">通知</tspan>",
    ),
  )
  assert_true(svg.contains("text-anchor=\"start\""))
  assert_true(
    svg.contains(
      ">がき</tspan><tspan x=\"18\" y=\"210\">く、け</tspan><tspan x=\"18\" y=\"225\">こ</tspan>",
    ),
  )
}

///|
test "editor resolves data association QName children and replays exact history" {
  let xml =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" targetNamespace="urn:data-routing">
    #| <process id="P">
    #|  <dataObject id="Data"/><dataObjectReference id="Source" dataObjectRef="Data"/>
    #|  <task id="Original"><ioSpecification><dataInput id="Input"/></ioSpecification><dataInputAssociation id="A"><sourceRef xmlns:q="urn:data-routing">q:Source</sourceRef><targetRef>Input</targetRef></dataInputAssociation></task>
    #|  <intermediateThrowEvent id="New"><dataInput id="NewInput"/></intermediateThrowEvent>
    #| </process>
    #| <d:BPMNDiagram id="D"><d:BPMNPlane bpmnElement="P">
    #|  <d:BPMNShape id="S1" bpmnElement="Source"><dc:Bounds x="10" y="20" width="30" height="50"/></d:BPMNShape>
    #|  <d:BPMNShape id="S2" bpmnElement="Original"><dc:Bounds x="100" y="20" width="100" height="70"/></d:BPMNShape>
    #|  <d:BPMNShape id="S3" bpmnElement="New"><dc:Bounds x="100" y="130" width="100" height="70"/></d:BPMNShape>
    #|  <d:BPMNEdge bpmnElement="A" sourceElement="S1" targetElement="S2"><di:waypoint x="40" y="45"/><di:waypoint x="100" y="55"/></d:BPMNEdge>
    #| </d:BPMNPlane></d:BPMNDiagram>
    #|</definitions>
  let editor = Editor::new(parse(xml).0)
  let before = stringify(editor.document())
  let initial = draw(editor.document()).edges[0]
  assert_eq(initial.source_id, Some("Source"))
  assert_eq(initial.target_id, Some("Original"))
  ignore(editor.apply(Reconnect(id="A", source="Source", target="New")))
  let after = stringify(editor.document())
  assert_true(after.contains("<targetRef>NewInput</targetRef>"))
  assert_true(after.contains("targetElement=\"S3\""))
  assert_true(after.contains("q:Source</sourceRef>"))
  assert_eq(draw(editor.document()).edges[0].target_id, Some("New"))
  assert_true(editor.undo())
  assert_eq(stringify(editor.document()), before)
  assert_true(editor.redo())
  assert_eq(stringify(editor.document()), after)
}
