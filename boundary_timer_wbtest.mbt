///|
let boundary_timer_source : String =
  #|<b:definitions xmlns:b="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:p="urn:timer" targetNamespace="urn:timer">
  #|<b:process id="Process">
  #|<b:startEvent id="Start"/>
  #|<b:userTask id="Review"/>
  #|<b:boundaryEvent id="Timer" attachedToRef=" p:Review " cancelActivity="true"/>
  #|<b:endEvent id="Done"/>
  #|<b:userTask id="Escalate"/>
  #|<b:sequenceFlow id="Begin" sourceRef="Start" targetRef="Review"/>
  #|<b:sequenceFlow id="Complete" sourceRef="Review" targetRef="Done"/>
  #|<b:sequenceFlow id="Timeout" sourceRef="p:Timer" targetRef="p:Escalate"/>
  #|<b:sequenceFlow id="Escalated" sourceRef="Escalate" targetRef="Done"/>
  #|</b:process>
  #|</b:definitions>

///|
test "boundary timer is one semantic edit with exact history" {
  let editor = Editor::new(parse(boundary_timer_source).0)
  let before = stringify(editor.document())
  assert_true(editor.can_add_boundary_timer("Timer"))
  ignore(editor.apply(AddBoundaryTimer(id="Timer", minutes="1440")))
  let authored = stringify(editor.document())
  assert_true(authored.contains(">PT1440M</"))
  assert_false(editor.can_add_boundary_timer("Timer"))
  assert_true(editor.undo())
  assert_eq(stringify(editor.document()), before)
  for
    minutes in [
      "", "0", "01", " 1", "-1", "+1", "1.5", "1e2", "１", "1441", "99999999999999999",
    ] {
    let code = try {
      ignore(editor.apply(AddBoundaryTimer(id="Timer", minutes~)))
      ""
    } catch {
      @model.Failure::Failure(diagnostic) => diagnostic.code
    }
    assert_eq(code, "invalid-boundary-timer-minutes")
    assert_eq(stringify(editor.document()), before)
    assert_false(editor.can_undo())
    assert_true(editor.can_redo())
  }
  assert_true(editor.redo())
  assert_eq(stringify(editor.document()), authored)
  assert_false(Editor::new(parse(authored).0).can_add_boundary_timer("Timer"))
}

///|
test "an authored boundary timer can be triggered with a padded attachment" {
  let editor = Editor::new(parse(boundary_timer_source).0)
  let before = stringify(editor.document())
  ignore(editor.apply(AddBoundaryTimer(id="Timer", minutes="15")))
  let authored = stringify(editor.document())
  assert_true(authored.contains("attachedToRef=\" p:Review \""))
  let doc = editor.document()
  assert_true(validate_simulation(doc, "Process").is_empty())
  let sim = Simulator::new(doc, "Process")
  let waiting = sim.step()
  assert_eq(waiting.tokens.map(token => token.at), ["Review"])
  assert_eq(sim.boundary_targets().map(target => target.host_id), ["Review"])
  let triggered = sim.trigger_boundary("Timer")
  assert_eq(triggered.tokens.map(token => token.at), ["Escalate"])
  assert_true(
    triggered.transitions.any(transition => transition.action == "cancel"),
  )
  assert_eq(stringify(editor.document()), authored)
  assert_true(editor.undo())
  assert_eq(stringify(editor.document()), before)
  assert_false(editor.can_undo())
}

///|
fn assert_authored_timer_route(xml : String) -> Unit raise {
  let editor = Editor::new(parse(xml).0)
  assert_eq(stringify(editor.document()), xml)
  assert_true(editor.can_add_boundary_timer("Timer"))
  ignore(editor.apply(AddBoundaryTimer(id="Timer", minutes="15")))
  let authored = stringify(editor.document())
  let doc = parse(authored).0
  assert_eq(validate_simulation(doc, "Process").map(d => d.message), [])
  let sim = Simulator::new(doc, "Process")
  assert_eq(sim.step().tokens.map(token => token.at), ["Review"])
  assert_eq(sim.boundary_targets().map(target => target.boundary_id), ["Timer"])
  let fired = sim.trigger_boundary("Timer")
  assert_eq(fired.tokens.map(token => token.at), ["Escalate"])
  assert_eq(fired.tokens.map(token => token.arrived_by), [Some("Timeout")])
  assert_true(
    fired.transitions.any(t => t.action == "cancel" && t.from == Some("Review")),
  )
  assert_eq(sim.step().tokens.map(token => token.at), ["Done"])
  assert_true(sim.step().tokens.is_empty())
  assert_eq(stringify(sim.doc), authored)
  assert_true(editor.undo())
  assert_eq(stringify(editor.document()), xml)
}

///|
test "timer simulation ignores BPMN graph entries inside opaque extensions" {
  let xml = boundary_timer_source.replace(
    old="<b:userTask id=\"Review\"/>",
    new=(
      #|<b:userTask id="Review"><b:extensionElements><v:routes xmlns:v="urn:vendor">
      #|<b:complexGateway id="Metadata"/>
      #|<b:sequenceFlow id="FakeIncoming" sourceRef="Metadata" targetRef="p:Timer"/>
      #|<b:sequenceFlow id="FakeOutgoing" sourceRef="p:Timer" targetRef="Metadata"/>
      #|</v:routes></b:extensionElements></b:userTask>
    ),
  )
  assert_authored_timer_route(xml)
}

///|
test "timer simulation resolves XML whitespace around scoped flow endpoints" {
  let xml = boundary_timer_source
    .replace(
      old="sourceRef=\"p:Timer\" targetRef=\"p:Escalate\"",
      new="sourceRef=\" &#9;q:Timer&#10; \" targetRef=\"&#13;q:Escalate &#9;\"",
    )
    .replace(
      old="<b:sequenceFlow id=\"Timeout\"",
      new="<b:sequenceFlow xmlns:q=\"urn:timer\" id=\"Timeout\"",
    )
    .replace(
      old="sourceRef=\"Escalate\" targetRef=\"Done\"",
      new="sourceRef=\" &#10;Escalate \" targetRef=\"&#9;Done&#13;\"",
    )
  assert_authored_timer_route(xml)
}

///|
test "boundary timer rejects a foreign attachment namespace" {
  let xml = boundary_timer_source.replace_all(
    old="xmlns:p=\"urn:timer\"",
    new="xmlns:p=\"urn:foreign\"",
  )
  let editor = Editor::new(parse(xml).0)
  assert_false(editor.can_add_boundary_timer("Timer"))
  let code = try {
    ignore(editor.apply(AddBoundaryTimer(id="Timer", minutes="1")))
    ""
  } catch {
    @model.Failure::Failure(diagnostic) => diagnostic.code
  }
  assert_eq(code, "unsupported-boundary-timer")
  assert_false(editor.can_undo())
}

///|
test "reopened boundary timer changes only its duration and journals one edit" {
  let draft = Editor::new(parse(boundary_timer_source).0)
  ignore(draft.apply(AddBoundaryTimer(id="Timer", minutes="15")))
  let original = stringify(draft.document())
  let editor = Editor::new(parse(original).0)
  assert_eq(editor.boundary_timer_minutes("Timer"), Some("15"))
  ignore(editor.apply(UpdateBoundaryTimer(id="Timer", minutes="15")))
  assert_false(editor.can_undo())
  ignore(editor.apply(UpdateBoundaryTimer(id="Timer", minutes="30")))
  let updated = original.replace(old=">PT15M<", new=">PT30M<")
  assert_eq(stringify(editor.document()), updated)
  assert_eq(
    Editor::new(parse(updated).0).boundary_timer_minutes("Timer"),
    Some("30"),
  )
  assert_true(editor.undo())
  assert_false(editor.can_undo())
  assert_eq(stringify(editor.document()), original)
  assert_eq(editor.boundary_timer_minutes("Timer"), Some("15"))
  let code = try {
    ignore(editor.apply(UpdateBoundaryTimer(id="Timer", minutes="030")))
    ""
  } catch {
    @model.Failure::Failure(diagnostic) => diagnostic.code
  }
  assert_eq(code, "invalid-boundary-timer-minutes")
  ignore(editor.apply(UpdateBoundaryTimer(id="Timer", minutes="15")))
  assert_eq(stringify(editor.document()), original)
  assert_false(editor.can_undo())
  assert_true(editor.redo())
  assert_eq(stringify(editor.document()), updated)
}

///|
test "boundary timer update rejects decorated or noncanonical durations" {
  let draft = Editor::new(parse(boundary_timer_source).0)
  ignore(draft.apply(AddBoundaryTimer(id="Timer", minutes="15")))
  let original = stringify(draft.document())
  for
    value in [
      "PT015M", " PT15M ", "PT1441M", "PT1H", "<![CDATA[PT15M]]>", "PT<!-- keep -->15M",
      "PT15M<?example keep?>", "<b:expression/>PT15M",
    ] {
    let editor = Editor::new(parse(original.replace(old="PT15M", new=value)).0)
    let before = stringify(editor.document())
    assert_eq(editor.boundary_timer_minutes("Timer"), None)
    let code = try {
      ignore(editor.apply(UpdateBoundaryTimer(id="Timer", minutes="30")))
      ""
    } catch {
      @model.Failure::Failure(diagnostic) => diagnostic.code
    }
    assert_eq(code, "unsupported-boundary-timer")
    assert_eq(stringify(editor.document()), before)
    assert_false(editor.can_undo())
    assert_false(editor.can_redo())
  }
}
