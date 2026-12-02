///|
#derive(ToJson)
pub struct Token {
  serial : Int32
  at : String
  arrived_by : String?
  frame : Int32
}

///|
#derive(ToJson)
pub struct Transition {
  token : Int32
  from : String?
  to : String?
  via : String?
  action : String
}

///|
#derive(ToJson)
pub struct SimulationState {
  tokens : Array[Token]
  transitions : Array[Transition]
  diagnostics : Array[Diagnostic]
}

///|
priv struct Frame {
  subprocess : String
  parent : Int32
  entry_token : Int32
}

///|
pub struct Simulator {
  doc : Document
  priv graph : Connections
  start : String
  tokens : Array[Token]
  priv frames : Map[Int32, Frame]
  transitions : Array[Transition]
  diagnostics : Array[Diagnostic]
  mut next : Int32
}

///|
pub fn Simulator::new(
  doc : Document,
  process_id : String,
  start_id? : String,
) -> Simulator raise Failure {
  let snapshot = doc.copy()
  let process = required(snapshot, process_id)
  if !kind(process, "Process") {
    raise fail(
      "invalid-process",
      "Simulation requires a BPMN process",
      id=process_id,
    )
  }
  let candidates = children_of(snapshot, process, "StartEvent").filter(fn(e) {
    start_id is None || e.id() == start_id
  })
  guard candidates.length() == 1 && candidates[0].id() is Some(start) else {
    raise fail(
      "simulation-start",
      "Select one identified start event",
      id=process_id,
    )
  }
  let sim = {
    doc: snapshot,
    graph: connections(snapshot, from_endpoints=true),
    start,
    tokens: [],
    frames: {},
    transitions: [],
    diagnostics: [],
    next: 1,
  }
  ignore(sim.reset())
  sim
}

///|
pub fn Simulator::state(self : Simulator) -> SimulationState {
  {
    tokens: self.tokens.copy(),
    transitions: self.transitions.copy(),
    diagnostics: self.diagnostics.copy(),
  }
}

///|
fn add_token(
  sim : Simulator,
  to : String,
  arrived_by : String?,
  frame : Int32,
) -> Token {
  let token = { serial: sim.next, at: to, arrived_by, frame, }
  sim.next += 1
  sim.tokens.push(token)
  token
}

///|
pub fn Simulator::reset(self : Simulator) -> SimulationState {
  self.tokens.clear()
  self.transitions.clear()
  self.diagnostics.clear()
  self.frames.clear()
  self.next = 1
  let start = add_token(self, self.start, None, 0)
  self.transitions.push({
    token: start.serial,
    from: None,
    to: Some(self.start),
    via: None,
    action: "start",
  })
  self.state()
}

///|
fn blocked(
  sim : Simulator,
  node : @model.Entry,
  code : String,
  message : String,
) -> SimulationState {
  sim.diagnostics.push(node.located(code, message))
  sim.state()
}

///|
fn emit_flow(
  sim : Simulator,
  source : Token,
  flow : @model.Entry,
  frame : Int32,
) -> Unit {
  let target = node_ref(sim.doc, flow, "targetRef")
  let next = add_token(sim, target, flow.id(), frame)
  sim.transitions.push({
    token: next.serial,
    from: Some(source.at),
    to: Some(target),
    via: flow.id(),
    action: "flow",
  })
}

///|
fn remove_tokens(sim : Simulator, serials : Array[Int32]) -> Unit {
  for i = sim.tokens.length() - 1; i >= 0; i = i - 1 {
    if serials.contains(sim.tokens[i].serial) {
      ignore(sim.tokens.remove(i))
    }
  }
}

///|
fn active_frame(sim : Simulator, frame_id : Int32) -> Bool {
  sim.tokens.any(fn(t) { t.frame == frame_id }) ||
  sim.frames.values().any(fn(f) { f.parent == frame_id })
}

///|
fn expanded(doc : Document, entry : @model.Entry) -> Bool {
  let shapes = doc.entries.filter(fn(e) {
    e.kind == "bpmndi:BPMNShape" && node_ref(doc, e, "bpmnElement") == id(entry)
  })
  if shapes.is_empty() {
    true
  } else {
    shapes.any(fn(e) { is_true(doc, e, "isExpanded") })
  }
}

///|
fn unsupported(doc : Document, e : @model.Entry) -> Bool {
  [
    "bpmn:InclusiveGateway", "bpmn:ComplexGateway", "bpmn:EventBasedGateway", "bpmn:CallActivity",
    "bpmn:AdHocSubProcess", "bpmn:Transaction", "bpmn:BoundaryEvent", "bpmn:IntermediateThrowEvent",
  ].contains(e.kind) ||
  is_true(doc, e, "triggeredByEvent") ||
  is_true(doc, e, "isForCompensation") ||
  has_child(e, "multiInstanceLoopCharacteristics") ||
  has_child(e, "standardLoopCharacteristics") ||
  (
    (kind(e, "StartEvent") || kind(e, "EndEvent")) &&
    !event_defs(doc, e).is_empty()
  )
}

///|
pub fn Simulator::step(
  self : Simulator,
  serial? : Int32,
  choice? : String,
  trigger~ : Bool = false,
) -> SimulationState raise Failure {
  self.diagnostics.clear()
  if self.tokens.is_empty() {
    return self.state()
  }
  guard self.tokens
    .iter()
    .find_first(fn(t) { serial is None || serial == Some(t.serial) })
    is Some(token) else {
    raise fail("unknown-token", "Unknown simulation token")
  }
  let doc = self.doc
  let node = required(doc, token.at)
  let outgoing = self.graph.outgoing.get(node.index).unwrap_or([])
  if unsupported(doc, node) {
    return blocked(
      self,
      node,
      "simulation-unsupported",
      "Unsupported execution semantics for " + node.kind,
    )
  }
  if kind(node, "IntermediateCatchEvent") && !trigger {
    return blocked(
      self, node, "simulation-waiting", "Trigger the catch event to advance its token",
    )
  }
  if kind(node, "ReceiveTask") && !trigger {
    return blocked(
      self, node, "simulation-waiting", "Trigger the receive task to advance its token",
    )
  }
  if is_a(doc, node, "SubProcess") {
    let starts = children_of(doc, node, "StartEvent")
    if !expanded(doc, node) || starts.length() != 1 || id(starts[0]) == "" {
      return blocked(
        self, node, "simulation-unsupported", "Subprocess requires expanded notation and one start event",
      )
    }
    if outgoing.length() != 1 ||
      outgoing.any(has_condition) ||
      node_ref(doc, outgoing[0], "targetRef") == "" {
      return blocked(
        self, node, "simulation-unsupported", "Subprocess requires one unconditional outgoing flow",
      )
    }
    if children_of(doc, node, "BoundaryEvent").length() > 0 ||
      doc.entries.any(fn(e) {
        kind(e, "BoundaryEvent") &&
        node_ref(doc, e, "attachedToRef") == id(node)
      }) {
      return blocked(
        self, node, "simulation-unsupported", "Subprocess boundary events are unsupported",
      )
    }
    remove_tokens(self, [token.serial])
    let frame = self.next
    self.frames[frame] = {
      subprocess: token.at,
      parent: token.frame,
      entry_token: token.serial,
    }
    let next = add_token(self, id(starts[0]), None, frame)
    self.transitions.push({
      token: next.serial,
      from: Some(node.id().unwrap_or("")),
      to: starts[0].id(),
      via: None,
      action: "enter-subprocess",
    })
    return self.state()
  }
  if kind(node, "EndEvent") {
    remove_tokens(self, [token.serial])
    self.transitions.push({
      token: token.serial,
      from: Some(token.at),
      to: None,
      via: None,
      action: "end",
    })
    if token.frame != 0 &&
      !active_frame(self, token.frame) &&
      self.frames.get(token.frame) is Some(frame) {
      self.frames.remove(token.frame)
      let sub = required(doc, frame.subprocess)
      let outgoing = self.graph.outgoing.get(sub.index).unwrap_or([])
      let boundary = Token::{
        serial: frame.entry_token,
        at: frame.subprocess,
        arrived_by: None,
        frame: frame.parent,
      }
      self.transitions.push({
        token: frame.entry_token,
        from: Some(token.at),
        to: Some(frame.subprocess),
        via: None,
        action: "leave-subprocess",
      })
      for flow in outgoing {
        emit_flow(self, boundary, flow, frame.parent)
      }
    }
    return self.state()
  }
  let parallel = kind(node, "ParallelGateway")
  let exclusive = kind(node, "ExclusiveGateway")
  if outgoing.is_empty() {
    return blocked(
      self, node, "simulation-dead-end", "No outgoing sequence flow",
    )
  }
  if !exclusive && outgoing.any(has_condition) {
    return blocked(
      self, node, "simulation-unsupported", "Conditional flows require an exclusive choice in this simulator",
    )
  }
  let flows = if exclusive &&
    (outgoing.length() > 1 || outgoing.any(has_condition)) {
    guard choice is Some(flow_id) else {
      return blocked(
        self,
        node,
        "simulation-choice",
        "Choose an outgoing flow: " + outgoing.map(id).join(", "),
      )
    }
    guard outgoing.iter().find_first(fn(f) { f.id() == Some(flow_id) })
      is Some(flow) else {
      raise fail("invalid-choice", "Choice is not an outgoing flow", id=flow_id)
    }
    [flow]
  } else {
    outgoing
  }
  if flows.any(fn(f) { node_ref(doc, f, "targetRef") == "" }) {
    return blocked(
      self, node, "simulation-missing-target", "Outgoing flow requires a local target",
    )
  }
  let mut consumed = [token.serial]
  if parallel {
    let incoming = self.graph.incoming.get(node.index).unwrap_or([])
    if incoming.length() > 1 {
      consumed = []
      for flow in incoming {
        let match_token = if token.arrived_by == flow.id() {
          Some(token)
        } else {
          self.tokens
          .iter()
          .find_first(fn(candidate) {
            candidate.at == token.at &&
            candidate.frame == token.frame &&
            candidate.arrived_by == flow.id() &&
            !consumed.contains(candidate.serial)
          })
        }
        guard match_token is Some(candidate) else {
          return blocked(
            self, node, "simulation-join", "Parallel join is waiting for all incoming flows",
          )
        }
        consumed.push(candidate.serial)
      }
    }
  }
  remove_tokens(self, consumed)
  for flow in flows {
    emit_flow(self, token, flow, token.frame)
  }
  self.state()
}
