///|
pub(all) enum BoundaryHost {
  TokenHost(Int32)
  FrameHost(Int32)
}

///|
#derive(ToJson)
pub struct BoundaryTarget {
  boundary_id : String
  host_id : String
  token_serial : Int32?
  frame_id : Int32?
}

///|
pub fn Simulator::boundary_targets(self : Simulator) -> Array[BoundaryTarget] {
  let result = []
  for boundary in self.doc.entries {
    guard @simulation.boundary_host(self.doc, boundary) is Some(host) &&
      boundary.id() is Some(boundary_id) &&
      host.id() is Some(host_id) else {
      continue
    }
    for token in self.tokens {
      if token.at == host_id &&
        !self.fired_durations.contains((boundary.index, token.serial)) {
        result.push({
          boundary_id,
          host_id,
          token_serial: Some(token.serial),
          frame_id: None,
        })
      }
    }
    let frames = self.frames.keys().to_array()
    frames.sort()
    for frame_id in frames {
      let frame = self.frames[frame_id]
      // Entering the subprocess preserves the activation of the original token.
      if frame.subprocess == host_id &&
        !self.fired_durations.contains((boundary.index, frame.entry_token)) {
        result.push({
          boundary_id,
          host_id,
          token_serial: None,
          frame_id: Some(frame_id),
        })
      }
    }
  }
  result
}

///|
fn descends_from(sim : Simulator, frame : Int32, ancestor : Int32) -> Bool {
  let mut current = frame
  while current != 0 {
    if current == ancestor {
      return true
    }
    guard sim.frames.get(current) is Some(frame) else { return false }
    current = frame.parent
  }
  false
}

///|
pub fn Simulator::trigger_boundary(
  self : Simulator,
  boundary_id : String,
  host? : BoundaryHost,
) -> SimulationState raise Failure {
  let boundary = @model_ops.required(self.doc, boundary_id)
  guard @simulation.boundary_host(self.doc, boundary) is Some(_) else {
    raise @model_ops.fail(
      "invalid-boundary",
      "Only a boundary timer can be manually triggered",
      id=boundary_id,
    )
  }
  let candidates = self
    .boundary_targets()
    .filter(target => {
      if target.boundary_id != boundary_id {
        return false
      }
      match host {
        Some(TokenHost(serial)) => target.token_serial == Some(serial)
        Some(FrameHost(frame)) => target.frame_id == Some(frame)
        None => true
      }
    })
  guard candidates is [candidate] else {
    if candidates.is_empty() {
      raise @model_ops.fail(
        "inactive-boundary-host",
        "The boundary requires an active host token or subprocess frame",
        id=boundary_id,
      )
    }
    raise @model_ops.fail(
      "ambiguous-boundary-host",
      "Select the host token or subprocess frame for this boundary",
      id=boundary_id,
    )
  }
  let (serial, scope, frame) = match candidate.frame_id {
    Some(frame_id) => {
      let frame = self.frames[frame_id]
      (frame.entry_token, frame.parent, Some(frame_id))
    }
    None => {
      let token = self.tokens
        .iter()
        .find_first(t => Some(t.serial) == candidate.token_serial)
        .unwrap()
      (token.serial, token.frame, None)
    }
  }
  let flows = self.graph.outgoing.get(boundary.index).unwrap_or([])
  guard !flows.is_empty() else {
    raise @model_ops.fail(
      "invalid-boundary",
      "The boundary timer requires an outgoing flow",
      id=boundary_id,
    )
  }
  self.diagnostics.clear()
  let non_interrupting = ["false", "0"].contains(
    @model_ops.attr(boundary, "cancelActivity"),
  )
  if !non_interrupting {
    let canceled = self.tokens.filter(t => {
      t.serial == serial ||
      frame
      .map(ancestor => descends_from(self, t.frame, ancestor))
      .unwrap_or(false)
    })
    remove_tokens(self, canceled.map(t => t.serial))
    for token in canceled {
      self.transitions.push({
        token: token.serial,
        from: Some(token.at),
        to: None,
        via: None,
        action: "cancel",
      })
    }
    if frame is Some(ancestor) {
      let descendants = self.frames
        .keys()
        .filter(key => descends_from(self, key, ancestor))
        .to_array()
      for key in descendants {
        self.frames.remove(key)
      }
    }
  }
  self.transitions.push({
    token: serial,
    from: Some(candidate.host_id),
    to: Some(boundary_id),
    via: None,
    action: "trigger-boundary",
  })
  let event = { serial, at: boundary_id, arrived_by: None, frame: scope, }
  for flow in flows {
    emit_flow(self, event, flow, scope)
  }
  if non_interrupting &&
    @simulation.literal_boundary_duration(self.doc, boundary) {
    self.fired_durations.insert((boundary.index, serial))
  }
  self.state()
}
