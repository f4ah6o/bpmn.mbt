///|
test "move translates authored subprocess waypoints on the requested plane" {
  let xml =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" targetNamespace="urn:test">
    #| <process id="P"><subProcess id="S"><task id="A"/><task id="B"/><sequenceFlow id="F" sourceRef="A" targetRef="B"/></subProcess></process>
    #| <d:BPMNDiagram id="Other"><d:BPMNPlane bpmnElement="P"/></d:BPMNDiagram>
    #| <d:BPMNDiagram id="D"><d:BPMNPlane bpmnElement="P">
    #|  <d:BPMNShape bpmnElement="S" isExpanded="1"><dc:Bounds x="10" y="10" width="250" height="180"/></d:BPMNShape>
    #|  <d:BPMNShape bpmnElement="A"><dc:Bounds x="40" y="40" width="60" height="40"/></d:BPMNShape>
    #|  <d:BPMNShape bpmnElement="B"><dc:Bounds x="140" y="100" width="60" height="40"/></d:BPMNShape>
    #|  <d:BPMNEdge bpmnElement="F"><di:waypoint x="100" y="060"/><di:waypoint x="115" y="060"/><di:waypoint x="115" y="120.0"/><di:waypoint x="140" y="120.0"/></d:BPMNEdge>
    #| </d:BPMNPlane></d:BPMNDiagram>
    #|</definitions>
  let editor = Editor::new(parse(xml).0)
  let before = stringify(editor.document())
  ignore(editor.apply(Move(id="S", x=50, y=10), diagram_id="D"))
  let after = stringify(editor.document())
  assert_true(
    after.contains(
      "<di:waypoint x=\"140\" y=\"060\"/><di:waypoint x=\"155\" y=\"060\"/><di:waypoint x=\"155\" y=\"120.0\"/><di:waypoint x=\"180\" y=\"120.0\"/>",
    ),
  )
  assert_true(editor.undo())
  assert_eq(stringify(editor.document()), before)
  assert_true(editor.redo())
  assert_eq(stringify(editor.document()), after)
}
