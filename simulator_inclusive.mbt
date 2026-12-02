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
fn incoming_predecessors(
  sim : Simulator,
  join : @model.Entry,
  flows : Array[@model.Entry],
) -> Set[Int32] {
  let doc = sim.doc
  let pending = flows.filter_map(flow => {
    doc.lookup(node_ref(doc, flow, "sourceRef"))
  })
  let visited = Set([])
  while pending.pop() is Some(node) {
    if node.index == join.index ||
      visited.contains(node.index) ||
      node.parent != join.parent {
      continue
    }
    visited.insert(node.index)
    for flow in sim.graph.incoming.get(node.index).unwrap_or([]) {
      if doc.lookup(node_ref(doc, flow, "sourceRef")) is Some(source) {
        pending.push(source)
      }
    }
  }
  visited
}

///|
fn inclusive_arrivals(
  sim : Simulator,
  token : Token,
  join : @model.Entry,
  incoming : Array[@model.Entry],
) -> Array[Int32]? {
  let arrivals = []
  let missing = []
  let supplied = []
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
      Some(candidate) => {
        arrivals.push(candidate.serial)
        supplied.push(flow)
      }
      None => missing.push(flow)
    }
  }
  if missing.is_empty() {
    return Some(arrivals)
  }
  let reaches_missing = incoming_predecessors(sim, join, missing)
  let reaches_supplied = incoming_predecessors(sim, join, supplied)
  // Upstream excludes each live scope that can also reach a supplied flow.
  let requires_wait = fn(id : String) -> Bool {
    match sim.doc.lookup(id) {
      Some(node) =>
        reaches_missing.contains(node.index) &&
        !reaches_supplied.contains(node.index)
      None => false
    }
  }
  if sim.tokens.any(t => t.frame == token.frame && requires_wait(t.at)) ||
    sim.frames
    .values()
    .any(child => child.parent == token.frame && requires_wait(child.subprocess)) {
    None
  } else {
    Some(arrivals)
  }
}
