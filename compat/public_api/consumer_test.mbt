///|
test "consumer can construct and inspect public types through one import" {
  let (doc, _) = @bpmn.parse(
    "<definitions xmlns=\"http://www.omg.org/spec/BPMN/20100524/MODEL\" targetNamespace=\"urn:x\"><process id=\"P\"><startEvent id=\"S\"/><endEvent id=\"E\"/><sequenceFlow id=\"F\" sourceRef=\"S\" targetRef=\"E\"/></process></definitions>",
  )
  let editor = @bpmn.Editor::new(doc, history_limit=1)
  let command : @bpmn.Command = @bpmn.SetName("P", "Changed")
  ignore(editor.apply(command))
  assert_true(!@bpmn.diff(doc, editor.document()).semantic.is_empty())
  assert_true(editor.undo())
  let bounds : @bpmn.Bounds = { x: 0, y: 0, width: 100, height: 80, }
  assert_eq(bounds.width, 100)
  let (laid_out, _) = @bpmn.layout(doc, options={
    root_id: Some("P"),
    regenerate: true,
  })
  let drawing = @bpmn.draw(laid_out)
  assert_true(drawing.shapes[0].bounds.width > 0)
  assert_eq(@bpmn.drawing_svg(drawing), @bpmn.render_svg(laid_out))
  let simulator = @bpmn.Simulator::new(doc, "P")
  assert_eq(simulator.state().tokens[0].at, "S")
  ignore(@bpmn.lint(doc, config={ preset: "recommended", rules: {}, }))
}

///|
test "consumer can opt in to interoperable serialization" {
  let (doc, _) = @bpmn.parse(
    "<definitions xmlns=\"http://www.omg.org/spec/BPMN/20100524/MODEL\" xmlns:tns=\"urn:x\" targetNamespace=\"urn:x\"><process id=\"P\"><task id=\"A\"><outgoing>tns:F</outgoing></task><task id=\"B\"/><sequenceFlow id=\"F\" sourceRef=\"tns:A\" targetRef=\"B\"/></process></definitions>",
  )
  let before = @bpmn.stringify(doc)
  let exported = @bpmn.stringify_interoperable(doc)
  assert_true(exported.contains("sourceRef=\"A\""))
  assert_true(exported.contains("<outgoing>F</outgoing>"))
  assert_eq(@bpmn.stringify(doc), before)
}
