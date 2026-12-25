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

///|
test "documents and notes follow local activities without lane membership edits" {
  let xml =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test">
    #|<process id="P"><laneSet><lane id="L"><flowNodeRef>A</flowNodeRef><flowNodeRef>B</flowNodeRef><flowNodeRef>C</flowNodeRef></lane></laneSet>
    #|<dataObjectReference id="D"/><textAnnotation id="N"><text>Note</text></textAnnotation>
    #|<task id="A"><dataOutputAssociation id="W"><targetRef>D</targetRef></dataOutputAssociation></task>
    #|<task id="B"/><task id="C"><property id="X"/><dataInputAssociation id="R"><sourceRef>D</sourceRef><targetRef>X</targetRef></dataInputAssociation></task>
    #|<sequenceFlow id="F" sourceRef="A" targetRef="B"/><sequenceFlow id="G" sourceRef="B" targetRef="C"/>
    #|<association id="H" sourceRef="N" targetRef="C"/></process></definitions>
  let doc = parse(xml).0
  let original = stringify(doc)
  for direction in ["TB", "BT", "LR", "RL"] {
    let out = layout(doc, direction~).0
    let d = draw(out)
    let boxes = ["B", "C", "D", "N", "L"].map(key => {
      d.shapes.iter().find_first(s => s.id == key).unwrap().bounds
    })
    for i in 0..<2 {
      let host = boxes[i]
      let b = boxes[i + 2]
      let l = boxes[4]
      assert_true(
        b.x >= l.x &&
        b.y >= l.y &&
        b.x + b.width <= l.x + l.width &&
        b.y + b.height <= l.y + l.height,
      )
      if direction == "TB" || direction == "BT" {
        assert_true(
          (b.y - host.y).abs() < host.height && b.x >= host.x + host.width,
        )
      } else {
        assert_true(
          (b.x - host.x).abs() < host.width && b.y >= host.y + host.height,
        )
      }
    }
    assert_false(stringify(out).contains(">D</flowNodeRef>"))
    assert_eq(stringify(doc), original)
    assert_eq(stringify(out), stringify(layout(doc, direction~).0))
  }
}

///|
test "view contracts exclusive joins without editing the document" {
  let xml =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test">
    #|<process id="P"><startEvent id="A"/><startEvent id="B"/><exclusiveGateway id="J"/><task id="T"/>
    #|<sequenceFlow id="X" sourceRef="A" targetRef="J"/><sequenceFlow id="Y" sourceRef="B" targetRef="J"/>
    #|<sequenceFlow id="Z" sourceRef="J" targetRef="T"/></process></definitions>
  let doc = parse(xml).0
  let view = format_view(doc, options={ "hidePlainMerges": true })
  assert_eq(view.nodes.length(), 3)
  assert_eq(view.edges.length(), 2)
  assert_true(view.edges.all(e => e.target == "T"))
  assert_eq(format_view(doc).nodes.length(), 4)
}
