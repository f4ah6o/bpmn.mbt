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
  assert_true(@bpmn.validate_semantics(doc).is_empty())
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

///|
test "consumer draws and edits an anonymous DI address" {
  let (doc, _) = @bpmn.parse(
    (
      #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC">
      #|<process id="P"><task id="T"/></process>
      #|<d:BPMNDiagram><d:BPMNPlane bpmnElement="P"><d:BPMNShape bpmnElement="T"><dc:Bounds x="20" y="20" width="80" height="60"/></d:BPMNShape></d:BPMNPlane></d:BPMNDiagram>
      #|</definitions>
    ),
  )
  let detailed = @bpmn.draw_detailed(doc)
  let address : @bpmn.DiAddress = {
    diagram_key: detailed.diagram_key.unwrap(),
    di_key: detailed.shape_keys[0],
  }
  assert_eq(address.diagram_key, "#P/0")
  assert_eq(address.di_key, "#bpmndi:BPMNShape/T/0")
  assert_true(@bpmn.drawing_svg_detailed(detailed).contains("data-di-key"))
  let editor = @bpmn.Editor::new(doc)
  ignore(editor.apply(@bpmn.MoveDi(address~, x=40.0, y=60.0)))
  let after = @bpmn.stringify(editor.document())
  assert_eq(
    @bpmn.draw_detailed(editor.document()).drawing.shapes[0].bounds.x,
    40.0,
  )
  assert_true(editor.undo())
  assert_eq(@bpmn.stringify(editor.document()), @bpmn.stringify(doc))
  assert_true(editor.redo())
  assert_eq(@bpmn.stringify(editor.document()), after)
}

///|
test "consumer edits an ordered data association source" {
  let (doc, _) = @bpmn.parse(
    (
      #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:q="urn:test" targetNamespace="urn:test">
      #|<process id="P"><dataObject id="A"/><dataObject id="B"/><dataObject id="C"/>
      #|<task id="T"><dataInputAssociation id="Read"><sourceRef>A</sourceRef><sourceRef>q:B</sourceRef></dataInputAssociation></task>
      #|</process></definitions>
    ),
  )
  let editor = @bpmn.Editor::new(doc)
  ignore(editor.apply(@bpmn.SetDataSource(id="Read", occurrence=1, source="C")))
  let edited = @bpmn.stringify(editor.document())
  assert_true(
    edited.contains("<sourceRef>A</sourceRef><sourceRef>q:C</sourceRef>"),
  )
  assert_true(editor.undo())
  assert_eq(@bpmn.stringify(editor.document()), @bpmn.stringify(doc))
  assert_true(editor.redo())
  assert_eq(@bpmn.stringify(editor.document()), edited)
}

///|
test "consumer reconnects a conversation link in its collaboration" {
  let (doc, _) = @bpmn.parse(
    (
      #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI">
      #|<collaboration id="C"><participant id="P"/><conversation id="A"/><callConversation id="B"/><conversationLink id="Link" sourceRef="A" targetRef="P"/></collaboration>
      #|<d:BPMNDiagram id="D"><d:BPMNPlane bpmnElement="C">
      #|<d:BPMNShape bpmnElement="A"><dc:Bounds x="0" y="0" width="60" height="60"/></d:BPMNShape>
      #|<d:BPMNShape bpmnElement="B"><dc:Bounds x="0" y="100" width="60" height="60"/></d:BPMNShape>
      #|<d:BPMNShape bpmnElement="P"><dc:Bounds x="200" y="0" width="60" height="60"/></d:BPMNShape>
      #|<d:BPMNEdge bpmnElement="Link"><di:waypoint x="60" y="30"/><di:waypoint x="200" y="30"/></d:BPMNEdge>
      #|</d:BPMNPlane></d:BPMNDiagram></definitions>
    ),
  )
  let editor = @bpmn.Editor::new(doc)
  ignore(
    editor.apply(
      @bpmn.Reconnect(id="Link", source="B", target="P"),
      diagram_id="D",
    ),
  )
  assert_eq(@bpmn.draw(editor.document()).edges[0].source_id, Some("B"))
  let changed = @bpmn.stringify(editor.document())
  assert_true(editor.undo())
  assert_eq(@bpmn.stringify(editor.document()), @bpmn.stringify(doc))
  assert_true(editor.redo())
  assert_eq(@bpmn.stringify(editor.document()), changed)
}

///|
test "consumer appends and updates a task, expression, and waypoints" {
  let (doc, _) = @bpmn.parse(
    (
      #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><process id="P"><task id="A"/></process></definitions>
    ),
  )
  let editor = @bpmn.Editor::new(doc)
  ignore(
    editor.apply(
      @bpmn.Append(
        source="A",
        id="B",
        flow_id="F",
        type_name="Task",
        name="New task",
        x=350.0,
        y=70.0,
      ),
    ),
  )
  let appended = @bpmn.stringify(editor.document())
  assert_true(appended.contains("sourceRef=\"A\" targetRef=\"B\""))
  assert_true(editor.undo())
  assert_eq(@bpmn.stringify(editor.document()), @bpmn.stringify(doc))
  assert_true(editor.redo())
  assert_eq(@bpmn.stringify(editor.document()), appended)
  ignore(editor.apply(@bpmn.ReplaceTask(id="B", type_name="ServiceTask")))
  assert_eq(editor.document().lookup("B").unwrap().kind, "bpmn:ServiceTask")
  ignore(
    editor.apply(
      @bpmn.SetProperty(
        id="F",
        property="conditionExpression",
        value="approved",
      ),
    ),
  )
  assert_true(
    @bpmn.properties(editor.document(), "F").any(p => {
      p.key == "conditionExpression" && p.value == "approved"
    }),
  )
  let detailed = @bpmn.draw_detailed(editor.document())
  let address : @bpmn.DiAddress = {
    diagram_key: detailed.diagram_key.unwrap(),
    di_key: detailed.edge_keys[0],
  }
  let points = detailed.drawing.edges[0].points
  let last = points[points.length() - 1]
  ignore(
    editor.apply(
      @bpmn.UpdateWaypoints(address~, points=[
        points[0],
        { x: 250.0, y: 240.0, },
        last,
      ]),
    ),
  )
  assert_eq(@bpmn.draw(editor.document()).edges[0].points[1].y, 240.0)
}

///|
test "consumer supplies a generated value and edits a template transactionally" {
  let (doc, _) = @bpmn.parse(
    "<definitions xmlns=\"http://www.omg.org/spec/BPMN/20100524/MODEL\"><process id=\"P\"><task id=\"A\"/></process></definitions>",
  )
  let template : Json = {
    "id": "example",
    "version": 1,
    "name": "Example",
    "appliesTo": ["bpmn:Task"],
    "properties": [
      {
        "type": "Hidden",
        "generatedValue": { "type": "uuid" },
        "binding": { "type": "property", "name": "name" },
      },
      {
        "type": "Boolean",
        "id": "active",
        "value": false,
        "binding": { "type": "zeebe:property", "name": "active" },
      },
    ],
  }
  let uuid = "12345678-1234-4234-8234-123456789abc"
  let editor = @bpmn.Editor::new(doc)
  ignore(
    editor.apply(
      @bpmn.ApplyTemplateValues(id="A", template~, previous=None, generated=[
        uuid,
      ]),
    ),
  )
  let applied = @bpmn.stringify(editor.document())
  assert_true(applied.contains(uuid))
  assert_eq(
    @bpmn.template_fields(editor.document(), "A", template)[0].value,
    Json::boolean(false),
  )
  ignore(
    editor.apply(
      @bpmn.SetTemplateField(
        id="A",
        template~,
        field_id="active",
        value=Json::boolean(true),
        generated=[],
      ),
    ),
  )
  let changed = @bpmn.stringify(editor.document())
  assert_true(changed.contains(uuid))
  assert_true(editor.undo())
  assert_eq(@bpmn.stringify(editor.document()), applied)
  assert_true(editor.redo())
  assert_eq(@bpmn.stringify(editor.document()), changed)
  ignore(editor.apply(@bpmn.RemoveTemplate(id="A", template~)))
  assert_false(@bpmn.stringify(editor.document()).contains(uuid))
}

///|
test "consumer selects inclusive branches and fires a boundary timer" {
  let xml =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><process id="P">
    #|<startEvent id="S"/><inclusiveGateway id="G"/><task id="A"/><task id="B"/>
    #|<boundaryEvent id="Timer" attachedToRef="A"><timerEventDefinition/></boundaryEvent><endEvent id="E"/>
    #|<sequenceFlow id="Start" sourceRef="S" targetRef="G"/><sequenceFlow id="First" sourceRef="G" targetRef="A"/>
    #|<sequenceFlow id="Second" sourceRef="G" targetRef="B"/><sequenceFlow id="Normal" sourceRef="A" targetRef="E"/>
    #|<sequenceFlow id="Other" sourceRef="B" targetRef="E"/><sequenceFlow id="Timeout" sourceRef="Timer" targetRef="E"/>
    #|</process></definitions>
  let (doc, _) = @bpmn.parse(xml)
  let sim = @bpmn.Simulator::new(doc, "P")
  ignore(sim.step())
  let branch = sim.step_inclusive(["First", "Second"])
  assert_eq(branch.tokens.length(), 2)
  let target = sim.boundary_targets()[0]
  let after = sim.trigger_boundary(
    "Timer",
    host=@bpmn.TokenHost(target.token_serial.unwrap()),
  )
  assert_eq(after.tokens.map(t => t.at), ["B", "E"])
  assert_eq(
    after.transitions[after.transitions.length() - 1].via,
    Some("Timeout"),
  )
  assert_eq(sim.reset().tokens[0].at, "S")
}

///|
test "consumer applies atomic batches in one history step" {
  let source =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><process id="P"><task id="A"/><task id="B"/></process></definitions>
  let (doc, _) = @bpmn.parse(source)
  let editor = @bpmn.Editor::new(doc)
  let before = @bpmn.stringify(editor.document())
  ignore(editor.apply_batch([SetName("A", "First"), Delete("B")]))
  let after = @bpmn.stringify(editor.document())
  assert_true(before != after)
  assert_true(editor.undo())
  assert_eq(@bpmn.stringify(editor.document()), before)
  assert_false(editor.can_undo())
  let failed = Ok(
    editor.apply_batch([SetName("A", "Discard"), Delete("missing")]),
  ) catch {
    e => Err(e)
  }
  assert_true(failed is Err(_))
  assert_eq(@bpmn.stringify(editor.document()), before)
  assert_true(editor.redo())
  assert_eq(@bpmn.stringify(editor.document()), after)
}

///|
test "consumer can cut and paste an XML selection with DI" {
  let source =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><process id="P"><task id="A"/><task id="B"/><sequenceFlow id="Link" sourceRef="A" targetRef="B"/></process></definitions>
  let (doc, _) = @bpmn.parse(source)
  let (laid_out, _) = @bpmn.layout(doc)
  let key = @bpmn.draw_detailed(laid_out).diagram_key.unwrap()
  let editor = @bpmn.Editor::new(laid_out)
  let before = @bpmn.stringify(editor.document())
  let fragment = editor.cut_selection(["A", "B"], key)
  let after_cut = @bpmn.stringify(editor.document())
  assert_true(after_cut != before)
  ignore(editor.paste_selection(fragment, key, dx=40.0, dy=20.0))
  assert_true(@bpmn.stringify(editor.document()).contains("Link_copy"))
  assert_true(editor.undo())
  assert_eq(@bpmn.stringify(editor.document()), after_cut)
  assert_true(editor.undo())
  assert_eq(@bpmn.stringify(editor.document()), before)
}

///|
test "consumer auto-places a task in the native editor and undoes its flow" {
  let (doc, _) = @bpmn.parse(
    (
      #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><process id="P"><task id="A"/></process></definitions>
    ),
  )
  let editor = @bpmn.Editor::new(doc)
  let append : @bpmn.Command = @bpmn.AppendAuto(
    source="A",
    id="B",
    flow_id="F",
    type_name="Task",
    name="Automatic successor",
  )
  ignore(editor.apply(append))
  let drawing = @bpmn.draw(editor.document())
  let origin = drawing.shapes.iter().find_first(s => s.id == "A").unwrap().bounds
  let next = drawing.shapes.iter().find_first(s => s.id == "B").unwrap().bounds
  assert_true(next.x > origin.x + origin.width)
  assert_eq(drawing.edges[0].source_id, Some("A"))
  assert_eq(drawing.edges[0].target_id, Some("B"))
  assert_true(editor.undo())
  assert_eq(@bpmn.stringify(editor.document()), @bpmn.stringify(doc))
  assert_false(editor.undo())
}

///|
test "consumer aligns and distributes addressed shapes as single edits" {
  let (doc, _) = @bpmn.parse(
    (
      #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
      #| xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
      #| targetNamespace="urn:arrangement"><process id="P"><task id="A"/><task id="B"/><task id="C"/></process>
      #|<d:BPMNDiagram id="D"><d:BPMNPlane bpmnElement="P">
      #|<d:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="20" y="40" width="80" height="50"/></d:BPMNShape>
      #|<d:BPMNShape id="B_di" bpmnElement="B"><dc:Bounds x="140" y="110" width="120" height="76"/></d:BPMNShape>
      #|<d:BPMNShape id="C_di" bpmnElement="C"><dc:Bounds x="360" y="200" width="80" height="50"/></d:BPMNShape>
      #|</d:BPMNPlane></d:BPMNDiagram></definitions>
    ),
  )
  let editor = @bpmn.Editor::new(doc)
  let keys = ["C_di", "B_di", "A_di"]
  ignore(editor.arrange_selection(keys, "D", @bpmn.AlignLeft))
  assert_true(@bpmn.draw(editor.document()).shapes.all(s => s.bounds.x == 20.0))
  assert_true(editor.undo())
  assert_eq(@bpmn.stringify(editor.document()), @bpmn.stringify(doc))
  assert_false(editor.can_undo())
  ignore(editor.arrange_selection(keys, "D", @bpmn.DistributeHorizontal))
  let arranged = @bpmn.draw(editor.document()).shapes
  assert_eq(arranged[0].bounds.x, 20.0)
  assert_eq(arranged[1].bounds.x, 170.0)
  assert_eq(arranged[2].bounds.x, 360.0)
}

///|
test "consumer grows one expanded subprocess and moves a task in one edit" {
  let (doc, _) = @bpmn.parse(
    (
      #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
      #| xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
      #| targetNamespace="urn:growth"><process id="P"><subProcess id="S"><task id="A"/></subProcess></process>
      #|<d:BPMNDiagram id="D"><d:BPMNPlane bpmnElement="P">
      #|<d:BPMNShape id="S_di" bpmnElement="S" isExpanded="true"><dc:Bounds x="20" y="40" width="180" height="150"/></d:BPMNShape>
      #|<d:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="60" y="90" width="80" height="50"/></d:BPMNShape>
      #|</d:BPMNPlane></d:BPMNDiagram></definitions>
    ),
  )
  let editor = @bpmn.Editor::new(doc)
  ignore(
    editor.move_task_growing_subprocess(
      { diagram_key: "D", di_key: "A_di", },
      160.0,
      155.0,
    ),
  )
  let shapes = @bpmn.draw(editor.document()).shapes
  let frame = shapes.iter().find_first(s => s.id == "S").unwrap().bounds
  let task = shapes.iter().find_first(s => s.id == "A").unwrap().bounds
  assert_eq(frame.width, 244.0)
  assert_eq(frame.height, 189.0)
  assert_eq(task.x, 160.0)
  assert_eq(task.y, 155.0)
  assert_true(editor.undo())
  assert_eq(@bpmn.stringify(editor.document()), @bpmn.stringify(doc))
  assert_false(editor.can_undo())
}

///|
test "consumer grows nested subprocesses in one edit and preserves history on overflow" {
  let (doc, _) = @bpmn.parse(
    (
      #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
      #| xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
      #| targetNamespace="urn:nested-growth"><process id="P"><subProcess id="Fixed"><subProcess id="Outer"><subProcess id="Inner"><task id="A"/></subProcess></subProcess></subProcess></process>
      #|<d:BPMNDiagram id="D"><d:BPMNPlane bpmnElement="P">
      #|<d:BPMNShape id="Fixed_di" bpmnElement="Fixed" isExpanded="true"><dc:Bounds x="0" y="0" width="340" height="330"/></d:BPMNShape>
      #|<d:BPMNShape id="Outer_di" bpmnElement="Outer" isExpanded="true"><dc:Bounds x="10" y="20" width="220" height="190"/></d:BPMNShape>
      #|<d:BPMNShape id="Inner_di" bpmnElement="Inner" isExpanded="true"><dc:Bounds x="20" y="40" width="180" height="150"/></d:BPMNShape>
      #|<d:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="60" y="90" width="80" height="50"/></d:BPMNShape>
      #|</d:BPMNPlane></d:BPMNDiagram></definitions>
    ),
  )
  let editor = @bpmn.Editor::new(doc)
  let address : @bpmn.DiAddress = { diagram_key: "D", di_key: "A_di", }
  ignore(editor.move_task_growing_subprocess(address, 160.0, 155.0))
  let grown = @bpmn.stringify(editor.document())
  let shapes = @bpmn.draw(editor.document()).shapes
  let outer = shapes.iter().find_first(s => s.id == "Outer").unwrap().bounds
  let inner = shapes.iter().find_first(s => s.id == "Inner").unwrap().bounds
  let fixed = shapes.iter().find_first(s => s.id == "Fixed").unwrap().bounds
  assert_eq((inner.width, inner.height), (244.0, 189.0))
  assert_eq((outer.width, outer.height), (278.0, 233.0))
  assert_eq((fixed.width, fixed.height), (340.0, 330.0))
  assert_true(editor.undo())
  assert_eq(@bpmn.stringify(editor.document()), @bpmn.stringify(doc))
  assert_false(editor.can_undo())
  let rejected = try {
    ignore(editor.move_task_growing_subprocess(address, 250.0, 155.0))
    false
  } catch {
    _ => true
  }
  assert_true(rejected)
  assert_eq(@bpmn.stringify(editor.document()), @bpmn.stringify(doc))
  assert_false(editor.can_undo())
  assert_true(editor.redo())
  assert_eq(@bpmn.stringify(editor.document()), grown)
  assert_false(editor.can_redo())
}

///|
test "consumer transfers a task between lanes as one edit" {
  let (doc, _) = @bpmn.parse(
    (
      #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
      #| xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
      #| targetNamespace="urn:lanes"><process id="P"><laneSet id="S">
      #|<lane id="A"><flowNodeRef>T</flowNodeRef></lane><lane id="B"/></laneSet><task id="T"/></process>
      #|<d:BPMNDiagram id="D"><d:BPMNPlane bpmnElement="P">
      #|<d:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="0" y="0" width="220" height="100"/></d:BPMNShape>
      #|<d:BPMNShape id="B_di" bpmnElement="B"><dc:Bounds x="0" y="100" width="220" height="100"/></d:BPMNShape>
      #|<d:BPMNShape id="T_di" bpmnElement="T"><dc:Bounds x="60" y="20" width="80" height="50"/></d:BPMNShape>
      #|</d:BPMNPlane></d:BPMNDiagram></definitions>
    ),
  )
  let editor = @bpmn.Editor::new(doc)
  ignore(
    editor.move_task_to_lane(
      { diagram_key: "D", di_key: "T_di", },
      "B",
      60.0,
      123.0,
    ),
  )
  let xml = @bpmn.stringify(editor.document())
  let (reimport, diagnostics) = @bpmn.parse(xml)
  assert_eq(diagnostics.length(), 0)
  let task = @bpmn.draw(reimport).shapes
    .iter()
    .find_first(s => s.id == "T")
    .unwrap()
  assert_eq(task.bounds.y, 123.0)
  let lanes = reimport
    .references()
    .filter_map(reference => {
      if reference.property == "flowNodeRef" &&
        reference.target.bind(task => task.id()) == Some("T") {
        reference.owner.id()
      } else {
        None
      }
    })
  assert_eq(lanes, ["B"])
  assert_true(editor.undo())
  assert_eq(@bpmn.stringify(editor.document()), @bpmn.stringify(doc))
  assert_false(editor.can_undo())
  assert_true(editor.redo())
  assert_eq(@bpmn.stringify(editor.document()), xml)
}

///|
test "consumer binds a new local message to a blank intermediate catch" {
  let (doc, _) = @bpmn.parse(
    "<definitions xmlns=\"http://www.omg.org/spec/BPMN/20100524/MODEL\" targetNamespace=\"urn:x\"><process id=\"P\"><intermediateCatchEvent id=\"Catch\"/></process></definitions>",
  )
  let editor = @bpmn.Editor::new(doc)
  assert_eq(editor.message_binding_options("Catch").unwrap().length(), 0)
  let binding : @bpmn.MessageBinding = CreateMessage("Ready")
  ignore(editor.apply(@bpmn.BindMessage(id="Catch", binding~)))
  let after = @bpmn.stringify(editor.document())
  assert_true(after.contains("messageRef=\"Message\""))
  assert_true(after.contains("id=\"Message\" name=\"Ready\""))
  assert_true(editor.message_binding_options("Catch") is None)
  assert_true(editor.undo())
  assert_false(editor.can_undo())
  assert_eq(@bpmn.stringify(editor.document()), @bpmn.stringify(doc))
  assert_true(editor.redo())
  assert_eq(@bpmn.stringify(editor.document()), after)
}

///|
test "consumer rebinds a qualified local message reference in place" {
  let source =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:local="urn:x" targetNamespace="urn:x">
    #|<message id="Old" name="Original"/><message id="Next" name="Next message"/>
    #|<process id="P"><intermediateCatchEvent id="Catch"><messageEventDefinition id="Definition" messageRef="local:Old"/></intermediateCatchEvent></process>
    #|</definitions>
  let (doc, _) = @bpmn.parse(source)
  let editor = @bpmn.Editor::new(doc)
  let options = editor.message_rebinding_options("Catch").unwrap()
  assert_eq(options.current.id, "Old")
  assert_eq(options.current.name, "Original")
  assert_eq(options.alternatives.map(message => message.id), ["Next"])
  let same : @bpmn.MessageBinding = ExistingMessage("Old")
  let rejected = try {
    ignore(editor.apply(@bpmn.RebindMessage(id="Catch", binding=same)))
    false
  } catch {
    _ => true
  }
  assert_true(rejected)
  assert_false(editor.can_undo())
  let next : @bpmn.MessageBinding = ExistingMessage("Next")
  ignore(editor.apply(@bpmn.RebindMessage(id="Catch", binding=next)))
  let after = @bpmn.stringify(editor.document())
  let before = @bpmn.stringify(doc)
  assert_eq(after, before.replace(old="local:Old", new="Next"))
  assert_true(editor.undo())
  assert_eq(@bpmn.stringify(editor.document()), before)
  assert_false(editor.can_undo())
  assert_true(editor.redo())
  assert_eq(@bpmn.stringify(editor.document()), after)
}

///|
test "semantic validation uses actual endpoints even without explicit flow lists" {
  let (doc, _) = @bpmn.parse(
    (
      #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:graph">
      #|  <process id="P">
      #|    <task id="A"/><startEvent id="S"/>
      #|    <sequenceFlow id="F" sourceRef="A" targetRef="S"/>
      #|  </process>
      #|</definitions>
    ),
  )
  let diagnostics = @bpmn.validate_semantics(doc)
  assert_true(
    diagnostics.any(d => {
      d.code == "start-incoming" &&
      d.element_id == Some("S") &&
      d.severity == "error"
    }),
  )
}
