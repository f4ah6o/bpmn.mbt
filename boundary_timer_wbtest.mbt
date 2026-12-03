///|
let boundary_timer_source : String =
  #|<b:definitions xmlns:b="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:p="urn:timer" targetNamespace="urn:timer">
  #|<b:process id="Process">
  #|<b:startEvent id="Start"/>
  #|<b:userTask id="Review"/>
  #|<b:boundaryEvent id="Timer" attachedToRef=" p:Review " cancelActivity="true"/>
  #|<b:endEvent id="Done"/>
  #|<b:sequenceFlow id="Begin" sourceRef="Start" targetRef="Review"/>
  #|<b:sequenceFlow id="Complete" sourceRef="Review" targetRef="Done"/>
  #|<b:sequenceFlow id="Timeout" sourceRef="p:Timer" targetRef="p:Done"/>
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
  assert_eq(triggered.tokens.map(token => token.at), ["Done"])
  assert_true(
    triggered.transitions.any(transition => transition.action == "cancel"),
  )
  assert_eq(stringify(editor.document()), authored)
  assert_true(editor.undo())
  assert_eq(stringify(editor.document()), before)
  assert_false(editor.can_undo())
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
