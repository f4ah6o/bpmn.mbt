///|
test "store references follow the median user rank in every orientation" {
  let xml =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test">
    #|<process id="P"><dataStoreReference id="R" dataStoreRef="D"/>
    #|<startEvent id="S"/><task id="A"><dataOutputAssociation id="O"><targetRef>R</targetRef></dataOutputAssociation></task>
    #|<serviceTask id="B"><property id="X"/><dataInputAssociation id="I"><sourceRef>R</sourceRef><targetRef>X</targetRef></dataInputAssociation></serviceTask>
    #|<task id="C"><dataOutputAssociation id="W"><targetRef>R</targetRef></dataOutputAssociation></task>
    #|<sequenceFlow id="F" sourceRef="S" targetRef="A"/><sequenceFlow id="G" sourceRef="A" targetRef="B"/><sequenceFlow id="H" sourceRef="B" targetRef="C"/>
    #|</process><dataStore id="D"/></definitions>
  let doc = parse(xml).0
  for direction in ["TB", "BT", "LR", "RL"] {
    let d = draw(layout(doc, direction~).0)
    let r = d.shapes.iter().find_first(s => s.id == "R").unwrap().bounds
    let b = d.shapes.iter().find_first(s => s.id == "B").unwrap().bounds
    if direction == "TB" || direction == "BT" {
      assert_true((r.y - b.y).abs() < b.height)
      assert_true(r.x >= b.x + b.width)
    } else {
      assert_true((r.x - b.x).abs() < b.width)
      assert_true(r.y >= b.y + b.height)
    }
    assert_eq(d.edges.length(), 6)
  }
}
