///|
fn validate_inclusive_selection(
  outgoing : Array[@model.Entry],
  choices : Array[String]?,
) -> Array[@model.Entry] raise Failure {
  guard choices is Some(ids) else {
    return if outgoing.length() <= 1 { outgoing } else { [] }
  }
  if ids.is_empty() {
    raise @model_ops.fail("invalid-choice", "Select at least one outgoing flow")
  }
  let keys : Set[String] = Set([])
  for id in ids {
    if keys.contains(id) || !outgoing.any(flow => flow.id() == Some(id)) {
      raise @model_ops.fail(
        "invalid-choice",
        "The inclusive subset contains an unknown or repeated outgoing flow",
        id~,
      )
    }
    keys.insert(id)
  }
  outgoing.filter(flow => {
    flow.id().map(id => keys.contains(id)).unwrap_or(false)
  })
}

///|
fn reachable_incoming(
  sim : Simulator,
  frame : Int32,
  join : @model.Entry,
  missing : Set[Int32],
) -> Bool {
  let doc = sim.doc
  let pending = sim.tokens
    .filter(t => t.frame == frame)
    .filter_map(t => doc.lookup(t.at))
  for child in sim.frames.values() {
    if child.parent == frame && doc.lookup(child.subprocess) is Some(node) {
      pending.push(node)
    }
  }
  let visited = Set([])
  while pending.pop() is Some(node) {
    if node.index == join.index ||
      visited.contains(node.index) ||
      node.parent != join.parent {
      continue
    }
    visited.insert(node.index)
    for flow in sim.graph.outgoing.get(node.index).unwrap_or([]) {
      if missing.contains(flow.index) {
        return true
      }
      if doc.lookup(node_ref(doc, flow, "targetRef")) is Some(target) {
        pending.push(target)
      }
    }
  }
  false
}

///|
fn inclusive_arrivals(
  sim : Simulator,
  token : Token,
  join : @model.Entry,
  incoming : Array[@model.Entry],
) -> Array[Int32]? {
  let arrivals = []
  let missing = Set([])
  for flow in incoming {
    let candidate = if token.arrived_by == flow.id() {
      Some(token)
    } else {
      sim.tokens
      .iter()
      .find_first(other => {
        other.frame == token.frame &&
        other.at == token.at &&
        other.arrived_by == flow.id()
      })
    }
    match candidate {
      Some(candidate) => arrivals.push(candidate.serial)
      None => missing.insert(flow.index)
    }
  }
  if !missing.is_empty() && reachable_incoming(sim, token.frame, join, missing) {
    None
  } else {
    Some(arrivals)
  }
}
