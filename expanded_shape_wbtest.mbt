///|
test "BPMNShape expansion uses XML boolean whitespace without changing typed attributes" {
  let xml =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" targetNamespace="urn:expansion">
    #|<process id="P"><subProcess id="S"><task id="T"/></subProcess></process>
    #|<BPMNDiagram xmlns="http://www.omg.org/spec/BPMN/20100524/DI" id="D">
    #|<BPMNPlane bpmnElement="P">
    #|<BPMNShape id="Shape" bpmnElement="S" isExpanded=" &#9;1&#10;&#13; "><dc:Bounds x="0" y="0" width="160" height="120"/></BPMNShape>
    #|<BPMNShape id="Child" bpmnElement="T"><dc:Bounds x="170" y="20" width="100" height="80"/></BPMNShape>
    #|</BPMNPlane></BPMNDiagram></definitions>
  let (doc, _) = parse(xml)
  let shape = doc.lookup("Shape").unwrap()
  assert_eq(shape.node.get("isExpanded"), Some(" \t1\n\r "))
  assert_eq(doc.attribute(shape, "isExpanded"), Some(Json::boolean(false)))
  assert_true(@di.shape_is_expanded(shape))
  let drawing = draw(doc, diagram_id="D")
  assert_true(drawing.shapes[0].expanded)
  let diagnostics = lint(doc, config={
    preset: "none",
    rules: { "no-overlapping-elements": "warn", "standard-size": "warn" },
  })
  assert_eq(diagnostics.map(d => (d.code, d.element_id, d.message)), [
    (
      "no-overlapping-elements",
      Some("T"),
      "Element is outside of parent boundary",
    ),
  ])
  assert_true(stringify(doc).contains("isExpanded=\" &#9;1&#10;&#13; \""))

  let foreign = xml
    .replace(
      old="<BPMNShape id=\"Shape\"",
      new="<foreign:BPMNShape xmlns:foreign=\"urn:foreign\" xmlns:d=\"http://www.omg.org/spec/BPMN/20100524/DI\" xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" xsi:type=\"d:BPMNShape\" id=\"Shape\"",
    )
    .replace(
      old="height=\"120\"/></BPMNShape>",
      new="height=\"120\"/></foreign:BPMNShape>",
    )
  let (foreign_doc, _) = parse(foreign)
  let foreign_shape = foreign_doc.lookup("Shape").unwrap()
  assert_eq(foreign_shape.kind, "bpmndi:BPMNShape")
  assert_false(@di.shape_is_expanded(foreign_shape))
}

///|
test "typed DiagramElement expansion recognizes XML QName whitespace locally" {
  let xml =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" targetNamespace="urn:expansion">
    #|<d:BPMNDiagram id="D"><d:BPMNPlane>
    #|<di:DiagramElement id="Shape" xsi:type=" &#9;d:BPMNShape&#10;&#13; " isExpanded="1"/>
    #|<di:DiagramElement id="Nbsp" xsi:type="&#160;d:BPMNShape" isExpanded="1"/>
    #|<di:DiagramElement id="InternalSpace" xsi:type="d: BPMNShape" isExpanded="1"/>
    #|<di:DiagramElement id="Plain" isExpanded="1"/>
    #|</d:BPMNPlane></d:BPMNDiagram></definitions>
  let (doc, _) = parse(xml)
  let shapes = doc.entries.filter(e => e.node.uri == @model.di)
  assert_eq(shapes.map(e => e.kind), ["", "", "", ""])
  assert_eq(shapes.map(@di.shape_is_expanded), [true, false, false, false])
  assert_true(
    stringify(doc).contains("xsi:type=\" &#9;d:BPMNShape&#10;&#13; \""),
  )
}
