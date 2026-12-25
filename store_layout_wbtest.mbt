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

///|
test "related lane placement is visual, scope local and deterministic" {
  let xml =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test">
    #|<process id="P"><laneSet id="L">
    #|<lane id="One"><flowNodeRef>A</flowNodeRef><flowNodeRef>C</flowNodeRef></lane>
    #|<lane id="Two"><flowNodeRef>B</flowNodeRef></lane>
    #|</laneSet>
    #|<task id="A"><dataOutputAssociation id="O"><targetRef>R</targetRef></dataOutputAssociation></task>
    #|<serviceTask id="B"><property id="X"/><dataInputAssociation id="I"><sourceRef>R</sourceRef><targetRef>X</targetRef></dataInputAssociation><dataOutputAssociation id="W"><targetRef>Q</targetRef></dataOutputAssociation></serviceTask>
    #|<task id="C"><property id="Y"/><dataInputAssociation id="J"><sourceRef>Q</sourceRef><targetRef>Y</targetRef></dataInputAssociation></task>
    #|<sequenceFlow id="F" sourceRef="A" targetRef="B"/><sequenceFlow id="G" sourceRef="B" targetRef="C"/>
    #|<dataStoreReference id="R"/><dataStoreReference id="Q"/><dataStoreReference id="U"/>
    #|</process></definitions>
  let doc = parse(xml).0
  for direction in ["TB", "BT", "LR", "RL"] {
    let (out, issues) = layout(
      doc,
      direction~,
      data_store_placement="related-lane",
      lane_roles={ "One": "system" },
    )
    assert_true(issues.is_empty())
    let d = draw(out)
    for (key, lane) in [("R", "Two"), ("Q", "Two"), ("U", "One")] {
      let b = d.shapes.iter().find_first(s => s.id == key).unwrap().bounds
      let l = d.shapes.iter().find_first(s => s.id == lane).unwrap().bounds
      assert_true(
        b.x > l.x &&
        b.y > l.y &&
        b.x + b.width < l.x + l.width &&
        b.y + b.height < l.y + l.height,
      )
    }
    assert_false(stringify(out).contains(">R</flowNodeRef>"))
    assert_eq(stringify(layout(out).0), stringify(out))
  }
  let (custom, issues) = layout(doc, data_store_placement="related-lane", store_lanes={
    "R": "One",
  })
  assert_true(
    issues.any(i => {
      i.code == "ambiguous-store-lane" && i.element_id == Some("U")
    }),
  )
  let shapes = draw(custom).shapes
  let r = shapes.iter().find_first(s => s.id == "R").unwrap().bounds
  let one = shapes.iter().find_first(s => s.id == "One").unwrap().bounds
  assert_true(r.y > one.y && r.y + r.height < one.y + one.height)
}
