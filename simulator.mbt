///|
using @simulation {validate_graph, expanded, unsupported}

///|
using @graph {type Connections, has_condition}

///|
using @model_ops {children_of, id, is_a, kind, node_ref}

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
  priv fired_durations : Set[(Int32, Int32)]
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
  let (graph, issues) = validate_graph(snapshot, process_id, start_id)
  if issues.get(0) is Some(issue) {
    raise @model.Failure::Failure(issue)
  }
  let process = snapshot.lookup(process_id).unwrap()
  let start = start_id.unwrap_or(
    id(children_of(snapshot, process, "StartEvent")[0]),
  )
  let sim = {
    doc: snapshot,
    graph,
    start,
    tokens: [],
    frames: {},
    fired_durations: Set([]),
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
  self.fired_durations.clear()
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
pub fn Simulator::step(
  self : Simulator,
  serial? : Int32,
  choice? : String,
  trigger~ : Bool = false,
) -> SimulationState raise Failure {
  self.step_selected(serial, choice, None, trigger)
}

///|
pub fn Simulator::step_inclusive(
  self : Simulator,
  choices : Array[String],
  serial? : Int32,
) -> SimulationState raise Failure {
  self.step_selected(serial, None, Some(choices), false)
}

///|
fn Simulator::step_selected(
  self : Simulator,
  serial : Int32?,
  choice : String?,
  choices : Array[String]?,
  trigger : Bool,
) -> SimulationState raise Failure {
  if self.tokens.is_empty() {
    if serial is Some(_) || choices is Some(_) {
      raise @model_ops.fail("unknown-token", "Unknown simulation token")
    }
    self.diagnostics.clear()
    return self.state()
  }
  guard self.tokens
    .iter()
    .find_first(fn(t) { serial is None || serial == Some(t.serial) })
    is Some(token) else {
    raise @model_ops.fail("unknown-token", "Unknown simulation token")
  }
  let doc = self.doc
  let node = required(doc, token.at)
  let outgoing = self.graph.outgoing.get(node.index).unwrap_or([])
  let inclusive = kind(node, "InclusiveGateway")
  let selected = if inclusive {
    validate_inclusive_selection(
      outgoing,
      @model_ops.first_some(choices, choice.map(id => [id])),
    )
  } else {
    if choices is Some(_) {
      raise @model_ops.fail(
        "invalid-choice", "An outgoing subset requires an inclusive gateway",
      )
    }
    []
  }
  let ordinary = if inclusive {
    None
  } else {
    Some(@simulation.choose_flows(doc, node, outgoing, choice))
  }
  self.diagnostics.clear()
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
  let flows = if ordinary is Some(route) {
    match route {
      Waiting(code, message) => return blocked(self, node, code, message)
      Advance(flows) => flows
    }
  } else if selected.is_empty() {
    return blocked(
      self, node, "simulation-choice", "Choose one or more outgoing flows",
    )
  } else {
    selected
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
  if inclusive {
    let incoming = self.graph.incoming.get(node.index).unwrap_or([])
    if incoming.length() > 1 {
      guard inclusive_arrivals(self, token, node, incoming) is Some(arrivals) else {
        return blocked(
          self, node, "simulation-join", "Inclusive join is waiting for a reachable incoming flow",
        )
      }
      consumed = arrivals
    }
  }
  remove_tokens(self, consumed)
  for flow in flows {
    emit_flow(self, token, flow, token.frame)
  }
  self.state()
}
