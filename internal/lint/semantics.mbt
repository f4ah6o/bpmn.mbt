///|
using @model {type Entry}

///|
fn endpoint(doc : Document, e : Entry, property : String) -> Entry? {
  doc.resolve(e, attr(e, property))
}

///|
/// Resolve a nested lane or process participant through semantic containment.
/// Placement and overlapping pools in DI do not establish ownership.
fn ancestor_of_type(doc : Document, e : Entry, type_name : String) -> Int32? {
  for current = doc.parent(e) {
    guard current is Some(parent) else { return None }
    if is_a(doc, parent, type_name) {
      return Some(parent.index)
    }
    continue doc.parent(parent)
  }
}

///|
/// BPMN 2.0.2 pp. 244 and 248 allow an outer flow to reach a start
/// event or leave an end event on an expanded subprocess boundary.
/// Require evidence on one plane, not just a parent-child relationship.
fn on_subprocess_border(
  doc : Document,
  flow : Entry,
  event : Entry,
  source : Bool,
) -> Bool {
  guard kind(event, if source { "EndEvent" } else { "StartEvent" }) &&
    doc.parent(event) is Some(sub) &&
    is_a(doc, sub, "SubProcess") &&
    !is_true(doc, sub, "triggeredByEvent") &&
    sub.parent == flow.parent else {
    return false
  }
  let shapes = doc.entries.filter(e => e.kind == "bpmndi:BPMNShape")
  for shape in shapes {
    guard endpoint(doc, shape, "bpmnElement").map(t => t.index) ==
      Some(sub.index) &&
      ["true", "1"].contains(attr(shape, "isExpanded")) &&
      own_child(shape.node, @model.dc, "Bounds").bind(read_bounds) is Some(b) else {
      continue
    }
    for marker in shapes {
      guard marker.parent == shape.parent &&
        endpoint(doc, marker, "bpmnElement").map(t => t.index) ==
        Some(event.index) &&
        own_child(marker.node, @model.dc, "Bounds").bind(read_bounds) is Some(m) else {
        continue
      }
      let x = m.x + m.width / 2.0
      let y = m.y + m.height / 2.0
      if (
          x >= b.x &&
          x <= b.x + b.width &&
          ((y - b.y).abs() <= 0.5 || (y - b.y - b.height).abs() <= 0.5)
        ) ||
        (
          y >= b.y &&
          y <= b.y + b.height &&
          ((x - b.x).abs() <= 0.5 || (x - b.x - b.width).abs() <= 0.5)
        ) {
        return true
      }
    }
  }
  false
}

///|
fn check_sequence(doc : Document, flow : Entry, report : Report) -> Unit {
  let source = endpoint(doc, flow, "sourceRef")
  let target = endpoint(doc, flow, "targetRef")
  for i, node in [source, target] {
    guard node is Some(e) && is_a(doc, e, "FlowNode") else {
      report(
        "sequence-endpoint", flow, "Both sequence flow endpoints must resolve to flow nodes",
      )
      break
    }
    if e.parent != flow.parent && !on_subprocess_border(doc, flow, e, i == 0) {
      report(
        "sequence-scope", flow, "The flow and both endpoints must share one flow container",
      )
      break
    }
  }
  if @graph.has_condition(flow) &&
    source is Some(e) &&
    !is_a(doc, e, "Activity") &&
    !is_a(doc, e, "ChoreographyActivity") &&
    !kind(e, "ExclusiveGateway") &&
    !kind(e, "InclusiveGateway") &&
    !kind(e, "ComplexGateway") {
    report(
      "conditional-flow-source", flow, "A condition requires an activity or an exclusive, inclusive or complex gateway",
    )
  }
}

///|
fn check_gateway(
  doc : Document,
  e : Entry,
  graph : Connections,
  hosts : Map[Int32, Bool],
  report : Report,
) -> Unit {
  let n = graph.incoming.get(e.index).unwrap_or([]).length()
  let outgoing = graph.outgoing.get(e.index).unwrap_or([])
  let m = outgoing.length()
  let valid = match attr(e, "gatewayDirection") {
    "Diverging" => n <= 1 && m >= 2
    "Converging" => n >= 2 && m <= 1
    "Mixed" => n >= 2 && m >= 2
    _ => n >= 2 || m >= 2
  }
  if !valid {
    report(
      "gateway-direction", e, "Gateway must merge or split in the declared direction",
    )
  }
  if !kind(e, "EventBasedGateway") {
    return
  }
  if m < 2 {
    report(
      "event-gateway-branches", e, "An event-based gateway requires at least two outgoing flows",
    )
  }
  if is_true(doc, e, "instantiate") && n > 0 {
    report(
      "event-gateway-incoming", e, "An instantiating event-based gateway cannot have incoming flows",
    )
  }
  // Choreography event gateways may lead directly to choreography activities.
  if ancestor_of_type(doc, e, "Choreography") is Some(_) {
    return
  }
  let mut receive = false
  let mut message = false
  for flow in outgoing {
    guard endpoint(doc, flow, "targetRef") is Some(target) else { continue }
    if kind(target, "ReceiveTask") {
      receive = true
      if hosts.contains(target.index) {
        report(
          "event-gateway-boundary", target, "A receive task after an event gateway cannot have boundary events",
        )
      }
    } else if kind(target, "IntermediateCatchEvent") {
      let defs = event_defs(doc, target)
      if defs.any(d => kind(d, "MessageEventDefinition")) {
        message = true
      }
      if (defs.is_empty() && !has_unknown_definition(doc, target)) ||
        defs.any(d => {
          ![
            "bpmn:MessageEventDefinition", "bpmn:SignalEventDefinition", "bpmn:TimerEventDefinition",
            "bpmn:ConditionalEventDefinition",
          ].contains(d.kind)
        }) {
        report(
          "event-gateway-trigger", target, "Use a message, signal, timer or conditional trigger",
        )
      }
    } else {
      report(
        "event-gateway-target", e, "Each branch must lead to a receive task or intermediate catch event",
      )
    }
    if graph.incoming.get(target.index).unwrap_or([]).length() > 1 {
      report(
        "event-gateway-join", target, "An event gateway branch target cannot have additional incoming flows",
      )
    }
  }
  if receive && message {
    report(
      "event-gateway-mixed", e, "Do not mix message catch events and receive tasks on one event gateway",
    )
  }
}

///|
fn check_event(
  doc : Document,
  e : Entry,
  incoming : Bool,
  outgoing : Bool,
  report : Report,
) -> Unit {
  let defs = event_defs(doc, e)
  let unknown = has_unknown_definition(doc, e)
  let cancel = defs.any(d => kind(d, "CancelEventDefinition"))
  let compensation = defs.any(d => kind(d, "CompensateEventDefinition"))
  let link = defs.any(d => kind(d, "LinkEventDefinition"))
  let parent = doc.parent(e)
  let triggered = parent
    .map(p => is_a(doc, p, "SubProcess") && is_true(doc, p, "triggeredByEvent"))
    .unwrap_or(false)
  let error = defs.any(d => kind(d, "ErrorEventDefinition"))
  let invalid_trigger = defs.any(d => {
    match d.kind {
      "bpmn:TerminateEventDefinition" => !kind(e, "EndEvent")
      "bpmn:CancelEventDefinition" =>
        !kind(e, "EndEvent") && !kind(e, "BoundaryEvent")
      "bpmn:LinkEventDefinition" =>
        !kind(e, "IntermediateThrowEvent") && !kind(e, "IntermediateCatchEvent")
      "bpmn:TimerEventDefinition" | "bpmn:ConditionalEventDefinition" =>
        !is_a(doc, e, "CatchEvent")
      "bpmn:ErrorEventDefinition" =>
        !kind(e, "EndEvent") &&
        !kind(e, "BoundaryEvent") &&
        !(kind(e, "StartEvent") && triggered)
      "bpmn:EscalationEventDefinition" | "bpmn:CompensateEventDefinition" =>
        !is_a(doc, e, "ThrowEvent") &&
        !kind(e, "BoundaryEvent") &&
        !(kind(e, "StartEvent") && triggered)
      _ => false
    }
  })
  if invalid_trigger ||
    (kind(e, "BoundaryEvent") && defs.is_empty() && !unknown) {
    report(
      "event-trigger", e, "The event definition is not permitted in this event context",
    )
  }
  if kind(e, "StartEvent") &&
    error &&
    ["false", "0"].contains(attr(e, "isInterrupting")) {
    report(
      "error-start-interrupting", e, "An error start event must interrupt the containing scope",
    )
  }
  if kind(e, "StartEvent") {
    if incoming {
      report(
        "start-incoming", e, "A start event cannot have incoming sequence flows",
      )
    }
    if !outgoing {
      report(
        "start-outgoing", e, "A start event needs an outgoing sequence flow",
      )
    }
    if parent is Some(p) && is_a(doc, p, "SubProcess") {
      if !unknown && is_true(doc, p, "triggeredByEvent") == defs.is_empty() {
        report(
          "subprocess-start", e, "Only an event subprocess requires a typed subprocess start",
        )
      }
    }
  } else if kind(e, "EndEvent") {
    if outgoing {
      report(
        "end-outgoing", e, "An end event cannot have outgoing sequence flows",
      )
    }
    if !incoming {
      report("end-incoming", e, "An end event needs an incoming sequence flow")
    }
    if cancel && !parent.map(p => kind(p, "Transaction")).unwrap_or(false) {
      report("cancel-scope", e, "A cancel end event belongs in a transaction")
    }
  } else if kind(e, "BoundaryEvent") {
    if incoming {
      report(
        "boundary-incoming", e, "A boundary event cannot have incoming sequence flows",
      )
    }
    if compensation == outgoing && (!unknown || compensation) {
      report(
        "boundary-outgoing", e, "Boundary events require outgoing flow except compensation handlers, which forbid it",
      )
    }
    guard endpoint(doc, e, "attachedToRef") is Some(host) &&
      is_a(doc, host, "Activity") &&
      host.parent == e.parent &&
      !is_true(doc, host, "triggeredByEvent") else {
      report(
        "boundary-host", e, "Attach the boundary event to an activity in its own scope",
      )
      return
    }
    if cancel && !kind(host, "Transaction") {
      report(
        "cancel-scope", e, "A cancel boundary event requires a transaction",
      )
    }
    if (cancel || error) && ["false", "0"].contains(attr(e, "cancelActivity")) {
      report(
        "boundary-interrupting", e, "Cancel and error boundary events must interrupt the activity",
      )
    }
  } else if kind(e, "IntermediateThrowEvent") ||
    kind(e, "IntermediateCatchEvent") {
    if link {
      if kind(e, "IntermediateThrowEvent") != incoming ||
        kind(e, "IntermediateCatchEvent") != outgoing {
        report(
          "link-direction", e, "A throw link has incoming flow only; a catch link has outgoing flow only",
        )
      }
    } else if (!incoming || !outgoing) && !unknown {
      report(
        "intermediate-flow", e, "An intermediate event needs incoming and outgoing sequence flow",
      )
    }
  }
}

///|
fn check_message(
  doc : Document,
  e : Entry,
  implicit_process : Map[Int32, Int32],
  report : Report,
) -> Unit {
  guard doc.parent(e) is Some(collaboration) &&
    endpoint(doc, e, "sourceRef") is Some(source) &&
    endpoint(doc, e, "targetRef") is Some(target) else {
    report(
      "message-endpoint", e, "Message flow endpoints must resolve to interaction nodes",
    )
    return
  }
  let pools = children_of(doc, collaboration, "Participant")
  let owners = fn(node : Entry) {
    if kind(node, "Participant") {
      pools.filter(p => p.index == node.index)
    } else {
      let process = ancestor_of_type(doc, node, "Process")
      pools.filter(p => {
        process is Some(_) &&
        endpoint(doc, p, "processRef").map(t => t.index) == process
      })
    }
  }
  // The main process may appear without a surrounding pool (BPMN 2.0.2,
  // Fig 9.5). MIWG A.4.0 omits that participant entirely. Allow one such
  // process per collaboration, while still rejecting intra-process flows.
  let from = owners(source)
  let to = owners(target)
  for node in [source, target] {
    if !owners(node).is_empty() {
      continue
    }
    guard ancestor_of_type(doc, node, "Process") is Some(process) &&
      implicit_process.get(collaboration.index).unwrap_or(process) == process else {
      report(
        "message-participant", e, "Message endpoints must belong to participants or one internal process",
      )
      break
    }
    implicit_process[collaboration.index] = process
  }
  if (from is [a] && to is [b] && a.index == b.index) ||
    (
      from.is_empty() &&
      to.is_empty() &&
      ancestor_of_type(doc, source, "Process") is Some(process) &&
      ancestor_of_type(doc, target, "Process") == Some(process)
    ) {
    report(
      "message-same-participant", e, "A message flow cannot connect a participant to itself",
    )
  }
  for i, node in [source, target] {
    let valid = if kind(node, "Participant") {
      true
    } else if is_a(doc, node, "Event") {
      is_a(doc, node, if i == 0 { "ThrowEvent" } else { "CatchEvent" }) &&
      (
        event_defs(doc, node).any(d => kind(d, "MessageEventDefinition")) ||
        has_unknown_definition(doc, node)
      )
    } else if is_a(doc, node, "Activity") {
      !(i == 0 && kind(node, "ReceiveTask")) &&
      !(i == 1 && kind(node, "SendTask"))
    } else {
      false
    }
    if !valid {
      report(
        "message-endpoint", e, "Invalid interaction node or direction for a message flow",
      )
      break
    }
  }
}

///|
/// Opt-in BPMN 2.0.2 graph checks (clauses 7, 9 and 10). Unlike lint,
/// derive connectivity from the edge itself, even without incoming/outgoing
/// children. Schema and XML diagnostics remain separate.
pub fn validate_semantics(doc : Document) -> Array[Diagnostic] {
  let result = []
  let report : Report = fn(code, entry, message) {
    result.push(entry.located(code, message, severity="error"))
  }
  let implicit_process = Map([])
  let active : Map[Int32, Bool] = Map([])
  let hosts : Map[Int32, Bool] = Map([])
  for e in doc.entries {
    if e.node.uri != @model.bpmn ||
      @model_ops.inside_bpmn_metadata(doc, e, fn(p, tag, type_name) {
        p.node.uri == @model.bpmn &&
        (p.node.name_part == tag || kind(p, type_name))
      }) {
      continue
    }
    active[e.index] = true
    if kind(e, "BoundaryEvent") &&
      endpoint(doc, e, "attachedToRef") is Some(host) {
      hosts[host.index] = true
    }
  }
  let refs = doc
    .references()
    .filter(r => {
      active.contains(r.owner.index) && r.descriptor.uri == @model.bpmn
    })
  let graph = @graph.connections(refs, from_endpoints=true)
  for r in refs {
    if r.property == "flowNodeRef" && kind(r.owner, "Lane") {
      if !r.target
        .map(t => {
          is_a(doc, t, "FlowNode") &&
          t.parent == ancestor_of_type(doc, r.owner, "FlowElementsContainer")
        })
        .unwrap_or(false) {
        report(
          "lane-scope",
          r.owner,
          "A lane may only reference flow nodes from its flow container",
        )
      }
    } else if (r.property == "incoming" || r.property == "outgoing") &&
      is_a(doc, r.owner, "FlowNode") {
      let key = if r.property == "incoming" { "targetRef" } else { "sourceRef" }
      if !r.target
        .map(t => {
          kind(t, "SequenceFlow") &&
          endpoint(doc, t, key).map(node => node.index) == Some(r.owner.index)
        })
        .unwrap_or(false) {
        report(
          "sequence-reference",
          r.owner,
          "Incoming or outgoing reference contradicts the sequence flow endpoints",
        )
      }
    }
  }
  for e in doc.entries {
    if !active.contains(e.index) {
      continue
    }
    if kind(e, "SequenceFlow") {
      check_sequence(doc, e, report)
      continue
    }
    if kind(e, "MessageFlow") {
      check_message(doc, e, implicit_process, report)
      continue
    }
    if !is_a(doc, e, "FlowNode") {
      continue
    }
    let incoming = graph.incoming.contains(e.index)
    let outgoing = graph.outgoing.get(e.index).unwrap_or([])
    if is_a(doc, e, "Gateway") {
      check_gateway(doc, e, graph, hosts, report)
    }
    if is_a(doc, e, "Event") {
      let event_incoming = if kind(e, "StartEvent") {
        graph.incoming
        .get(e.index)
        .unwrap_or([])
        .any(f => !on_subprocess_border(doc, f, e, false))
      } else {
        incoming
      }
      let event_outgoing = if kind(e, "EndEvent") {
        outgoing.any(f => !on_subprocess_border(doc, f, e, true))
      } else {
        !outgoing.is_empty()
      }
      check_event(doc, e, event_incoming, event_outgoing, report)
    }
    if attr(e, "default") != "" &&
      !is_a(doc, e, "Activity") &&
      !kind(e, "ExclusiveGateway") &&
      !kind(e, "InclusiveGateway") &&
      !kind(e, "ComplexGateway") {
      report(
        "default-source", e, "This node type cannot specify a default flow",
      )
    }
    if attr(e, "default") != "" &&
      !outgoing.any(f => {
        Some(f.index) == endpoint(doc, e, "default").map(d => d.index)
      }) {
      report(
        "default-flow", e, "The default must reference an outgoing sequence flow",
      )
    }
    if is_a(doc, e, "SubProcess") && is_true(doc, e, "triggeredByEvent") {
      if incoming || !outgoing.is_empty() {
        report(
          "event-subprocess-flow", e, "Event subprocesses cannot have incoming or outgoing sequence flows",
        )
      }
      if children_of(doc, e, "StartEvent").length() != 1 {
        report(
          "event-subprocess-start", e, "An event subprocess requires exactly one start event",
        )
      }
    }
    if is_true(doc, e, "isForCompensation") &&
      (incoming || !outgoing.is_empty()) {
      report(
        "compensation-flow", e, "A compensation activity cannot participate in normal sequence flow",
      )
    }
  }
  let warn : Report = fn(code, entry, message) {
    result.push(entry.located(code, message, severity="warning"))
  }
  check_advanced(doc, active, refs, graph, report, warn)
  check_collaboration_rules(doc, active, refs, report, warn)
  check_foundation_rules(doc, active, refs, graph, report, warn)
  result
}
