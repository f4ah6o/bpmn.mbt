///|
let duration_boundary_fixture =
  #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
  #|  xmlns:b="http://www.omg.org/spec/BPMN/20100524/MODEL"
  #|  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:v="urn:vendor"
  #|  targetNamespace="urn:duration" xmlns:q="urn:duration">
  #|  ROOT
  #|  <process id="P">
  #|    <startEvent id="Start"/><parallelGateway id="Fork"/><task id="Host"/>
  #|    <boundaryEvent id="Timer" attachedToRef="Host" cancelActivity="false">SPEC</boundaryEvent>
  #|    <boundaryEvent id="Other" attachedToRef="Host" cancelActivity="0">
  #|      <timerEventDefinition><timeDuration>PT15M</timeDuration></timerEventDefinition>
  #|    </boundaryEvent>
  #|    <intermediateCatchEvent id="Expired"/><endEvent id="OtherEnd"/>
  #|    <sequenceFlow id="In" sourceRef="Start" targetRef="Fork"/>
  #|    <sequenceFlow id="First" sourceRef="Fork" targetRef="Host"/>
  #|    <sequenceFlow id="Second" sourceRef="Fork" targetRef="Host"/>
  #|    <sequenceFlow id="Reenter" sourceRef="Host" targetRef="Host"/>
  #|    <sequenceFlow id="Timeout" sourceRef="Timer" targetRef="Expired"/>
  #|    <sequenceFlow id="AfterTimeout" sourceRef="Expired" targetRef="OtherEnd"/>
  #|    <sequenceFlow id="OtherFlow" sourceRef="Other" targetRef="OtherEnd"/>
  #|  </process>
  #|</definitions>

///|
fn duration_boundary_sim(
  spec : String,
  root~ : String = "",
  cancel~ : String = "false",
) -> Simulator raise Failure {
  let xml = duration_boundary_fixture
    .replace(old="SPEC", new=spec)
    .replace(old="ROOT", new=root)
    .replace(
      old="cancelActivity=\"false\"",
      new="cancelActivity=\"" + cancel + "\"",
    )
  let sim = Simulator::new(parse(xml).0, "P")
  ignore(sim.step())
  ignore(sim.step())
  sim
}

///|
test "literal boundary duration is local to the event and host activation" {
  let sim = duration_boundary_sim(
    "<timerEventDefinition><timeDuration>PT15M</timeDuration></timerEventDefinition>",
    cancel=" &#9;0&#10;&#13;",
  )
  assert_eq(sim.tokens.map(token => token.serial), [3, 4])
  let ambiguous = Ok(sim.trigger_boundary("Timer")) catch { e => Err(e) }
  guard ambiguous is Err(Failure(issue)) else {
    fail("expected ambiguous host")
  }
  assert_eq(issue.code, "ambiguous-boundary-host")
  let first = sim.trigger_boundary("Timer", host=TokenHost(3))
  assert_eq(first.tokens.map(token => (token.serial, token.at)), [
    (3, "Host"),
    (4, "Host"),
    (5, "Expired"),
  ])
  assert_eq(first.transitions[4].token, 3)
  assert_eq(first.transitions[4].action, "trigger-boundary")
  assert_eq(first.transitions[5].via, Some("Timeout"))
  assert_eq(first.transitions[5].token, 5)
  // A stale selection must preserve existing diagnostics as well as the trace.
  let waiting = sim.step(serial=5)
  assert_eq(waiting.diagnostics[0].code, "simulation-waiting")
  let before = ToJson::to_json(sim.state())
  let stale = Ok(sim.trigger_boundary("Timer", host=TokenHost(3))) catch {
    e => Err(e)
  }
  guard stale is Err(Failure(issue)) else { fail("expected inactive host") }
  assert_eq(issue.code, "inactive-boundary-host")
  assert_eq(ToJson::to_json(sim.state()), before)
  assert_eq(sim.boundary_targets().map(t => (t.boundary_id, t.token_serial)), [
    ("Timer", Some(4)),
    ("Other", Some(3)),
    ("Other", Some(4)),
  ])
  let second = sim.trigger_boundary("Timer")
  assert_eq(second.transitions[6].token, 4)
  assert_eq(second.tokens.last().unwrap().serial, 6)
  ignore(sim.trigger_boundary("Other", host=TokenHost(3)))
  let reentry = sim.step(serial=3).tokens.last().unwrap()
  assert_eq(
    (reentry.serial, reentry.at, reentry.arrived_by),
    (8, "Host", Some("Reenter")),
  )
  let third = sim.trigger_boundary("Timer")
  assert_eq(third.transitions[11].token, 8)
  assert_eq(third.transitions[11].action, "trigger-boundary")
  ignore(sim.reset())
  ignore(sim.step())
  ignore(sim.step())
  let fresh = sim.trigger_boundary("Timer", host=TokenHost(3))
  assert_eq(fresh.tokens.map(token => token.serial), [3, 4, 5])
  assert_eq(fresh.transitions.length(), 6)
}

///|
test "XML-padded cancelActivity preserves manual repeatability for standard timers" {
  for
    spec in [
      "<timeCycle>R2/PT15M</timeCycle>", "<timeDate>2026-12-04T12:00:00Z</timeDate>",
      "<timeDuration>${delay}</timeDuration>",
    ] {
    let sim = duration_boundary_sim(
      "<timerEventDefinition>" + spec + "</timerEventDefinition>",
      cancel="&#9;false&#10;&#13;",
    )
    let once = sim.trigger_boundary("Timer", host=TokenHost(3))
    assert_eq(once.tokens.map(token => token.serial), [3, 4, 5])
    let twice = sim.trigger_boundary("Timer", host=TokenHost(3))
    assert_eq(twice.tokens.map(token => token.serial), [3, 4, 5, 6])
    assert_eq(twice.transitions[6].token, 3)
  }
}

///|
test "classifies only standard inline literal boundary durations" {
  for
    duration in [
      "<timeDuration>PT15M</timeDuration>", "<timeDuration> P1Y2M3DT4H5M6.75S </timeDuration>",
      "<timeDuration>P1D</timeDuration>", "<timeDuration>PT0.5S</timeDuration>",
      "<timeDuration>PT0H15M</timeDuration>", "<timeDuration xsi:type=\"b:tFormalExpression\"><![CDATA[PT0H15M]]></timeDuration>",
      "<timeDuration xsi:type=\" tExpression \">PT15M</timeDuration>",
    ] {
    let sim = duration_boundary_sim(
      "<timerEventDefinition><documentation>Timer</documentation>" +
      duration +
      "</timerEventDefinition>",
    )
    ignore(sim.trigger_boundary("Timer", host=TokenHost(3)))
    assert_eq(
      sim
      .boundary_targets()
      .filter(t => t.boundary_id == "Timer")
      .map(t => t.token_serial),
      [Some(4)],
    )
  }
  for
    spec in [
      "<timerEventDefinition/>", "<timerEventDefinition><timeDuration> </timeDuration></timerEventDefinition>",
      "<timerEventDefinition><timeDuration>${delay}</timeDuration></timerEventDefinition>",
      "<timerEventDefinition><timeDuration>PT15M / 2</timeDuration></timerEventDefinition>",
      "<timerEventDefinition><timeDuration>PT</timeDuration></timerEventDefinition>",
      "<timerEventDefinition><timeDuration>P1DT</timeDuration></timerEventDefinition>",
      "<timerEventDefinition><timeDuration>PT1M2H</timeDuration></timerEventDefinition>",
      "<timerEventDefinition><timeDuration>PT15M</timeDuration><timeDuration>PT1H</timeDuration></timerEventDefinition>",
      "<timerEventDefinition><timeDuration>PT15M</timeDuration><timeCycle>R2/PT15M</timeCycle></timerEventDefinition>",
      "<timerEventDefinition><timeCycle>R2/PT15M</timeCycle></timerEventDefinition>",
      "<timerEventDefinition><timeDate>2026-12-04T12:00:00Z</timeDate></timerEventDefinition>",
      "<timerEventDefinition><v:timeDuration>PT15M</v:timeDuration></timerEventDefinition>",
      "<timerEventDefinition><timeDuration>PT15M<v:expression/></timeDuration></timerEventDefinition>",
      "<timerEventDefinition><timeDuration xsi:type=\"b:FormalExpression\">PT15M</timeDuration></timerEventDefinition>",
      "<timerEventDefinition><timeDuration xsi:type=\"v:tFormalExpression\">PT15M</timeDuration></timerEventDefinition>",
      "<timerEventDefinition><timeDuration xsi:type=\"b:tFormalExpression\" language=\"urn:expression\">PT15M</timeDuration></timerEventDefinition>",
      "<timerEventDefinition><timeDuration v:resource=\"delay\">PT15M</timeDuration></timerEventDefinition>",
      "<eventDefinitionRef>q:Definition</eventDefinitionRef>",
    ] {
    let sim = duration_boundary_sim(
      spec,
      root="<timerEventDefinition id=\"Definition\"><timeDuration>PT15M</timeDuration></timerEventDefinition>",
    )
    ignore(sim.trigger_boundary("Timer", host=TokenHost(3)))
    let again = sim.trigger_boundary("Timer", host=TokenHost(3))
    assert_eq(again.tokens.map(token => token.serial), [3, 4, 5, 6])
    assert_eq(again.transitions[6].token, 3)
  }
}

///|
test "other duration spellings remain manually repeatable" {
  for
    text in [
      "P2W", "PT0,5S", "P1.5D", "-PT15M", "+PT15M", "PT1.5H", "PT1.5M", "PT0S", "P0D",
      "PT0.000S", "P0Y0M0DT0H0M0.0S", "PT.5S", "PT1.S", "PT0.٥S", "PT１S", "P",
      "pt15m", "PT1M2M", "PT1S1M", "PT1.5S2",
    ] {
    let sim = duration_boundary_sim(
      "<timerEventDefinition><timeDuration>" +
      text +
      "</timeDuration></timerEventDefinition>",
    )
    ignore(sim.trigger_boundary("Timer", host=TokenHost(3)))
    let again = sim.trigger_boundary("Timer", host=TokenHost(3))
    assert_eq(again.tokens.map(token => token.serial), [3, 4, 5, 6])
  }
}

///|
test "only BPMN event definition references affect literal duration classification" {
  let timer = "<timerEventDefinition><timeDuration>PT15M</timeDuration></timerEventDefinition>"
  for
    (attr, child, repeatable) in [
      (" v:eventDefinitionRef=\"custom-policy\"", "", false),
      ("", "<v:eventDefinitionRef>custom-policy</v:eventDefinitionRef>", false),
      (" eventDefinitionRef=\"q:Definition\"", "", true),
      (" b:eventDefinitionRef=\"q:Definition\"", "", true),
    ] {
    let xml = duration_boundary_fixture
      .replace(old="ROOT", new="")
      .replace(old="SPEC", new=child + timer)
      .replace(old="id=\"Timer\"", new="id=\"Timer\"" + attr)
    let doc = parse(xml).0
    let before = stringify(doc)
    let sim = Simulator::new(doc, "P")
    ignore(sim.step())
    ignore(sim.step())
    ignore(sim.trigger_boundary("Timer", host=TokenHost(3)))
    let active = sim
      .boundary_targets()
      .any(t => t.boundary_id == "Timer" && t.token_serial == Some(3))
    assert_eq(active, repeatable)
    assert_eq(stringify(doc), before)
  }
}

///|
test "a failed boundary firing leaves the activation available" {
  let sim = duration_boundary_sim(
    "<timerEventDefinition><timeDuration>PT15M</timeDuration></timerEventDefinition>",
  )
  let index = sim.doc.lookup("Timer").unwrap().index
  // An outgoing-flow failure is normally caught by simulation preflight.
  let flows = sim.graph.outgoing[index]
  sim.graph.outgoing.remove(index)
  let before = ToJson::to_json(sim.state())
  let targets = sim.boundary_targets().map(target => ToJson::to_json(target))
  let failed = Ok(sim.trigger_boundary("Timer", host=TokenHost(3))) catch {
    e => Err(e)
  }
  guard failed is Err(Failure(issue)) else { fail("expected invalid boundary") }
  assert_eq(issue.code, "invalid-boundary")
  assert_eq(ToJson::to_json(sim.state()), before)
  assert_eq(
    sim.boundary_targets().map(target => ToJson::to_json(target)),
    targets,
  )
  sim.graph.outgoing[index] = flows
  assert_eq(
    sim.trigger_boundary("Timer", host=TokenHost(3)).tokens.last().unwrap().at,
    "Expired",
  )
}

///|
test "subprocess entry preserves the duration state of each activation" {
  let subprocess =
    #|<subProcess id="Host">
    #|  <startEvent id="InnerStart"/><endEvent id="InnerEnd"/>
    #|  <sequenceFlow id="InnerFlow" sourceRef="InnerStart" targetRef="InnerEnd"/>
    #|</subProcess>
  let xml = duration_boundary_fixture
    .replace(old="ROOT", new="")
    .replace(old="<task id=\"Host\"/>", new=subprocess)
    .replace(old="cancelActivity=\"false\"", new="cancelActivity=\" false \"")
    .replace(
      old="SPEC",
      new="<timerEventDefinition><timeDuration>PT15M</timeDuration></timerEventDefinition>",
    )
  let sim = Simulator::new(parse(xml).0, "P")
  ignore(sim.step())
  ignore(sim.step())
  ignore(sim.trigger_boundary("Timer", host=TokenHost(3)))
  ignore(sim.step(serial=3))
  let inside = sim.step(serial=4)
  assert_eq(inside.tokens.map(t => (t.serial, t.at, t.frame)), [
    (5, "Expired", 0),
    (6, "InnerStart", 6),
    (7, "InnerStart", 7),
  ])
  assert_eq(sim.boundary_targets().map(t => (t.boundary_id, t.frame_id)), [
    ("Timer", Some(7)),
    ("Other", Some(6)),
    ("Other", Some(7)),
  ])
  let before = ToJson::to_json(inside)
  let stale = Ok(sim.trigger_boundary("Timer", host=FrameHost(6))) catch {
    e => Err(e)
  }
  guard stale is Err(Failure(issue)) else { fail("expected inactive frame") }
  assert_eq(issue.code, "inactive-boundary-host")
  assert_eq(ToJson::to_json(sim.state()), before)
  let fired = sim.trigger_boundary("Timer")
  assert_eq(fired.transitions[fired.transitions.length() - 2].token, 4)
  assert_eq(fired.tokens.map(t => (t.serial, t.at, t.frame)), [
    (5, "Expired", 0),
    (6, "InnerStart", 6),
    (7, "InnerStart", 7),
    (8, "Expired", 0),
  ])
  assert_eq(sim.boundary_targets().map(t => t.boundary_id), ["Other", "Other"])
}
