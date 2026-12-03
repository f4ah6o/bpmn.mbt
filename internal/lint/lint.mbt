///|
using @di {read_bounds}

///|
using @graph {type Connections, connections, event_defs, has_condition}

///|
using @model_ops {
  attr,
  children_of,
  has_child,
  id,
  is_a,
  is_true,
  kind,
  node_ref,
  own_child,
}

///|
using @model {type Diagnostic, type Document}

///|
pub(all) struct LintConfig {
  preset : String
  rules : Map[String, String]
}

///|
let recommended_errors : ReadOnlyArray[String] = [
  "ad-hoc-sub-process", "conditional-flows", "end-event-required", "event-based-gateway",
  "event-sub-process-typed-start-event", "label-required", "link-event", "no-bpmndi",
  "no-complex-gateway", "no-disconnected", "no-duplicate-sequence-flows", "no-gateway-join-fork",
  "no-implicit-split", "no-implicit-end", "no-implicit-start", "single-blank-start-event",
  "single-event-definition", "start-event-required", "sub-process-blank-start-event",
]

///|
let recommended_warnings : ReadOnlyArray[String] = [
  "fake-join", "global", "no-inclusive-gateway", "no-multi-instance-termination",
  "no-overlapping-elements", "superfluous-gateway", "superfluous-label", "superfluous-termination",
]

///|
let correctness_errors : ReadOnlyArray[String] = [
  "ad-hoc-sub-process", "conditional-event", "event-based-gateway", "event-sub-process-typed-start-event",
  "link-event", "sub-process-blank-start-event", "single-blank-start-event",
]

///|
type Report = (String, @model.Entry, String) -> Unit

///|
fn check_link_events(
  doc : Document,
  scope : @model.Entry,
  report : Report,
) -> Unit {
  let groups : Map[String, Array[@model.Entry]] = Map([])
  for element in children_of(doc, scope, "Event") {
    if event_defs(doc, element)
      .iter()
      .find_first(fn(d) { kind(d, "LinkEventDefinition") })
      is Some(def) {
      let name = attr(def, "name")
      if name == "" {
        report("link-event", element, "Link event is missing link name")
      }
      let entries = groups.get(name).unwrap_or([])
      entries.push(element)
      groups[name] = entries
    }
  }
  for raw_name, entries in groups {
    let name = if raw_name == "" { "_" } else { raw_name }
    let catches = entries.filter(fn(e) { is_a(doc, e, "CatchEvent") })
    if entries.length() == 1 {
      let missing = if is_a(doc, entries[0], "ThrowEvent") {
        "catch"
      } else {
        "throw"
      }
      report(
        "link-event",
        entries[0],
        "Link " +
        missing +
        " event with link name <" +
        name +
        "> missing in scope",
      )
    } else if catches.length() > 1 {
      for event in catches {
        report(
          "link-event",
          event,
          "Duplicate link catch event with link name <" + name + "> in scope",
        )
      }
    } else if catches.is_empty() {
      for event in entries {
        report(
          "link-event",
          event,
          "Link catch event with link name <" + name + "> missing in scope",
        )
      }
    } else if raw_name != "" && entries.length() - catches.length() > 1 {
      report(
        "fake-join",
        catches[0],
        "Link throw events with link name <" + name + "> do not join",
      )
    }
  }
}

///|
fn check_container(
  doc : Document,
  node : @model.Entry,
  graph : Connections,
  report : Report,
) -> Unit {
  let ad_hoc = kind(node, "AdHocSubProcess")
  let subprocess = is_a(doc, node, "SubProcess")
  let triggered = is_true(doc, node, "triggeredByEvent")
  let type_label = if subprocess { "Sub process" } else { "Process" }
  let starts = children_of(doc, node, "StartEvent")
  let ends = children_of(doc, node, "EndEvent")
  let mut blank = 0
  for start in starts {
    let defs = event_defs(doc, start)
    if defs.is_empty() {
      blank += 1
      if subprocess && triggered {
        report(
          "event-sub-process-typed-start-event", start, "Start event is missing event definition",
        )
      }
    } else if subprocess && !triggered {
      report(
        "sub-process-blank-start-event", start, "Start event must be blank",
      )
    }
    if ad_hoc {
      report(
        "ad-hoc-sub-process", start, "A <Start Event> is not allowed in <Ad Hoc Sub Process>",
      )
    }
  }
  if ad_hoc {
    for end in ends {
      report(
        "ad-hoc-sub-process", end, "An <End Event> is not allowed in <Ad Hoc Sub Process>",
      )
    }
  } else if subprocess || kind(node, "Process") {
    if starts.is_empty() {
      report(
        "start-event-required",
        node,
        type_label + " is missing start event",
      )
    }
    if ends.is_empty() {
      report("end-event-required", node, type_label + " is missing end event")
    }
  }
  if blank > 1 {
    report(
      "single-blank-start-event",
      node,
      type_label + " has multiple blank start events",
    )
  }
  if subprocess || kind(node, "Process") {
    let terminals = children_of(doc, node, "FlowNode").filter(fn(e) {
      graph.outgoing.get(e.index).unwrap_or([]).is_empty()
    })
    let terminate = fn(e) {
      kind(e, "EndEvent") &&
      event_defs(doc, e).any(fn(d) { kind(d, "TerminateEventDefinition") })
    }
    let candidates = terminals.filter(terminate)
    if candidates.length() == 1 &&
      terminals.all(fn(e) {
        terminate(e) ||
        (
          is_a(doc, e, "SubProcess") &&
          is_true(doc, e, "triggeredByEvent") &&
          children_of(doc, e, "StartEvent").any(fn(start) {
            is_true(doc, start, "isInterrupting")
          })
        )
      }) {
      report(
        "superfluous-termination",
        candidates[0],
        "Termination is superfluous.",
      )
    }
  }
  check_link_events(doc, node, report)
}

///|
fn check_standard_size(
  doc : Document,
  shape : @model.Entry,
  element : @model.Entry,
  report : Report,
) -> Unit {
  guard own_child(shape.node, @model.dc, "Bounds").bind(read_bounds) is Some(b) else {
    return
  }
  if kind(element, "Participant") && node_ref(doc, element, "processRef") == "" {
    let horizontal = attr(shape, "isHorizontal") == "" ||
      is_true(doc, shape, "isHorizontal")
    if horizontal && b.height != 60 {
      report(
        "standard-size", element, "Element has a non-standard height; expected height of 60",
      )
    }
    if !horizontal && b.width != 60 {
      report(
        "standard-size", element, "Element has a non-standard width; expected width of 60",
      )
    }
    return
  }
  if is_a(doc, element, "SubProcess") && is_true(doc, shape, "isExpanded") {
    return
  }
  let (width, height) = if is_a(doc, element, "Task") ||
    is_a(doc, element, "SubProcess") ||
    kind(element, "CallActivity") {
    (100, 80)
  } else if is_a(doc, element, "Gateway") || kind(element, "DataStoreReference") {
    (50, 50)
  } else if is_a(doc, element, "Event") {
    (36, 36)
  } else if kind(element, "DataObjectReference") {
    (36, 50)
  } else {
    return
  }
  if b.width != width.to_double() || b.height != height.to_double() {
    report(
      "standard-size",
      element,
      "Element has a non-standard size; expected " +
      width.to_string() +
      "x" +
      height.to_string(),
    )
  }
}

///|
fn check_di(
  doc : Document,
  references : Array[@model.Reference],
  standard_size : Bool,
  report : Report,
) -> Unit {
  let di_entries : Map[Int32, @model.Entry] = Map([])
  for r in references {
    if ["bpmndi:BPMNShape", "bpmndi:BPMNEdge"].contains(r.owner.kind) &&
      r.property == "bpmnElement" &&
      r.target is Some(target) {
      di_entries[target.index] = r.owner
      if standard_size && r.owner.kind == "bpmndi:BPMNShape" {
        check_standard_size(doc, r.owner, target, report)
      }
    }
  }
  let bounds = fn(index) {
    di_entries
    .get(index)
    .bind(fn(e) { own_child(e.node, @model.dc, "Bounds").bind(read_bounds) })
  }
  let pool_by_process : Map[Int32, Int32] = Map([])
  for e in doc.entries {
    if kind(e, "Participant") &&
      doc.lookup(node_ref(doc, e, "processRef")) is Some(process) {
      pool_by_process[process.index] = e.index
    }
  }
  for e in doc.entries {
    let participant = kind(e, "Participant")
    let flow = is_a(doc, e, "FlowElement") && !kind(e, "DataObject")
    if (
        flow ||
        participant ||
        ["bpmn:Lane", "bpmn:MessageFlow"].contains(e.kind) ||
        is_a(doc, e, "Artifact")
      ) &&
      !di_entries.contains(e.index) {
      report("no-bpmndi", e, "Element is missing bpmndi")
    }
    if !(participant || flow) {
      continue
    }
    guard bounds(e.index) is Some(a) && doc.parent(e) is Some(parent) else {
      continue
    }
    if doc
      .children(parent)
      .any(fn(other) {
        if e.index == other.index ||
          node_ref(doc, e, "attachedToRef") == id(other) ||
          node_ref(doc, other, "attachedToRef") == id(e) {
          return false
        }
        match bounds(other.index) {
          Some(b) =>
            (
              (participant && kind(other, "Participant")) ||
              (flow && is_a(doc, other, "FlowElement"))
            ) &&
            a.x <= b.x + b.width &&
            b.x <= a.x + a.width &&
            a.y <= b.y + b.height &&
            b.y <= a.y + a.height
          None => false
        }
      }) {
      report(
        "no-overlapping-elements", e, "Element overlaps with other element",
      )
    }
    let container = if kind(parent, "Process") {
      pool_by_process.get(parent.index)
    } else if is_a(doc, parent, "SubProcess") &&
      di_entries
      .get(parent.index)
      .map(fn(d) { attr(d, "isExpanded") == "true" })
      .unwrap_or(false) {
      Some(parent.index)
    } else {
      None
    }
    if flow &&
      !kind(e, "DataStoreReference") &&
      container.bind(bounds) is Some(b) &&
      (
        a.x < b.x ||
        a.y < b.y ||
        a.x + a.width > b.x + b.width ||
        a.y + a.height > b.y + b.height
      ) {
      report(
        "no-overlapping-elements", e, "Element is outside of parent boundary",
      )
    }
  }
}

///|
fn check_globals(
  doc : Document,
  references : Array[@model.Reference],
  report : Report,
) -> Unit {
  let globals = doc.entries.filter(fn(e) {
    e.parent == Some(0) &&
    ["bpmn:Error", "bpmn:Escalation", "bpmn:Message", "bpmn:Signal"].contains(
      e.kind,
    )
  })
  for global in globals {
    let name = global.node.get("name")
    if name is Some(value) && value.trim().is_empty() {
      report("global", global, "Element is missing name")
    }
    let type_name = @schema.name_part(global.kind)
    if !references.any(fn(r) {
        let expected = type_name.to_lower() + "Ref"
        r.property == expected &&
        r.target.map(fn(t) { t.index }) == Some(global.index) &&
        (
          kind(r.owner, type_name + "EventDefinition") ||
          (
            type_name == "Message" &&
            ["bpmn:MessageFlow", "bpmn:ReceiveTask", "bpmn:SendTask"].contains(
              r.owner.kind,
            )
          )
        )
      }) {
      report("global", global, "Element is unused")
    }
    if globals
      .filter(fn(other) {
        other.kind == global.kind && other.node.get("name") == name
      })
      .length() !=
      1 {
      report("global", global, "Element name is not unique")
    }
  }
}

///|
fn executable_process(doc : Document, entry : @model.Entry) -> Bool {
  let mut cursor = doc.parent(entry)
  while cursor is Some(parent) {
    if kind(parent, "Process") {
      return is_true(doc, parent, "isExecutable")
    }
    cursor = doc.parent(parent)
  }
  false
}

///|
pub fn lint(
  doc : Document,
  config~ : LintConfig = { preset: "recommended", rules: {}, },
) -> Array[Diagnostic] {
  let severity = Map([])
  if config.preset == "correctness" {
    for code in correctness_errors {
      severity[code] = "error"
    }
    severity["no-duplicate-sequence-flows"] = "warning"
  } else if config.preset == "recommended" {
    for code in recommended_errors {
      severity[code] = "error"
    }
    for code in recommended_warnings {
      severity[code] = "warning"
    }
  }
  for code, value in config.rules {
    severity[code] = if value == "warn" { "warning" } else { value }
  }
  let results = []
  let report = fn(code : String, entry : @model.Entry, message : String) {
    let level = severity.get(code).unwrap_or("off")
    if level == "error" || level == "warning" {
      results.push(entry.located(code, message, severity=level))
    }
  }
  let references = doc.references()
  if severity.get(xor_flow_order_rule) is Some("warning" | "error") {
    check_xor_flow_order(doc, report)
  }
  check_globals(doc, references, report)
  check_di(
    doc,
    references,
    severity.get("standard-size").unwrap_or("off") != "off",
    report,
  )
  let graph = connections(references)
  let seen : Map[String, Bool] = Map([])
  let sources : Map[String, Bool] = Map([])
  let targets : Map[String, Bool] = Map([])
  for e in doc.entries {
    if e.node.uri != @model.bpmn {
      continue
    }
    if is_a(doc, e, "FlowElementsContainer") {
      check_container(doc, e, graph, report)
    }
    let outgoing = graph.outgoing.get(e.index).unwrap_or([])
    let incoming = graph.incoming.get(e.index).unwrap_or([])
    let count_out = outgoing.length()
    let count_in = incoming.length()
    let gateway = is_a(doc, e, "Gateway")
    let event = is_a(doc, e, "Event")
    let activity = is_a(doc, e, "Activity")
    let triggered = is_true(doc, e, "triggeredByEvent")
    let compensation = is_true(doc, e, "isForCompensation")
    let parent = doc.parent(e)
    let ad_hoc_parent = parent
      .map(fn(p) { kind(p, "AdHocSubProcess") })
      .unwrap_or(false)
    let defs = if event { event_defs(doc, e) } else { [] }
    let is_link = defs.any(fn(d) { kind(d, "LinkEventDefinition") })
    let comp_boundary = kind(e, "BoundaryEvent") &&
      defs.any(fn(d) { kind(d, "CompensateEventDefinition") })
    let default_flow = node_ref(doc, e, "default")
    let named = !attr(e, "name").trim().is_empty()
    if (
        is_a(doc, e, "FlowNode") ||
        kind(e, "Participant") ||
        kind(e, "Lane") ||
        (kind(e, "SequenceFlow") && has_condition(e))
      ) &&
      !kind(e, "ParallelGateway") &&
      !kind(e, "EventBasedGateway") &&
      (!gateway || count_out > 1) &&
      !is_a(doc, e, "SubProcess") &&
      !named {
      report("label-required", e, "Element is missing label/name")
    }
    if (event || gateway || is_a(doc, e, "Task") || is_a(doc, e, "SubProcess")) &&
      !triggered &&
      !ad_hoc_parent &&
      !compensation &&
      !(comp_boundary && defs.length() == 1) &&
      count_in == 0 &&
      count_out == 0 {
      report("no-disconnected", e, "Element is not connected")
    }
    if event || activity || gateway {
      if !triggered && !compensation && !ad_hoc_parent {
        if count_in == 0 &&
          !kind(e, "StartEvent") &&
          !kind(e, "BoundaryEvent") &&
          !(kind(e, "IntermediateCatchEvent") && is_link) {
          report("no-implicit-start", e, "Element is an implicit start")
        }
        let linked_compensation = comp_boundary &&
          parent
          .map(fn(p) {
            children_of(doc, p, "Association").any(fn(a) {
              node_ref(doc, a, "sourceRef") == id(e)
            })
          })
          .unwrap_or(false)
        if count_out == 0 &&
          !kind(e, "EndEvent") &&
          !linked_compensation &&
          !(kind(e, "IntermediateThrowEvent") && is_link) {
          report("no-implicit-end", e, "Element is an implicit end")
        }
      }
      if !gateway {
        if count_in > 1 {
          report("fake-join", e, "Incoming flows do not join")
        }
        if outgoing
          .filter(fn(f) { !has_condition(f) && id(f) != default_flow })
          .length() >
          1 {
          report("no-implicit-split", e, "Flow splits implicitly")
        }
      } else {
        if count_in > 1 && count_out > 1 {
          report("no-gateway-join-fork", e, "Gateway forks and joins")
        }
        if count_in == 1 && count_out == 1 {
          report(
            "superfluous-gateway", e, "Gateway is superfluous. It only has one source and target.",
          )
        }
        if kind(e, "ComplexGateway") {
          report(
            "no-complex-gateway", e, "Element type <bpmn:ComplexGateway> is discouraged",
          )
        }
        if kind(e, "InclusiveGateway") {
          report(
            "no-inclusive-gateway", e, "Element type <bpmn:InclusiveGateway> is discouraged",
          )
        }
        if kind(e, "EventBasedGateway") {
          if count_out < 2 {
            report(
              "event-based-gateway", e, "An <Event-based Gateway> must have at least 2 outgoing <Sequence Flows>",
            )
          }
          for flow in outgoing {
            if has_condition(flow) {
              report(
                "event-based-gateway", flow, "A <Sequence Flow> outgoing from an <Event-based Gateway> must not be conditional",
              )
            }
          }
        }
      }
    }
    if default_flow != "" || outgoing.any(has_condition) {
      for flow in outgoing {
        if !has_condition(flow) && id(flow) != default_flow {
          report(
            "conditional-flows", flow, "Sequence flow is missing condition",
          )
        }
      }
    }
    if defs.length() > 1 {
      report(
        "single-event-definition", e, "Event has multiple event definitions",
      )
    }
    if defs.iter().find_first(fn(d) { kind(d, "ConditionalEventDefinition") })
      is Some(def) &&
      executable_process(doc, e) &&
      own_child(def.node, @model.bpmn, "condition")
      .map(fn(condition) { condition.text() == "" })
      .unwrap_or(true) {
      report("conditional-event", e, "Conditional event is missing a condition")
    }
    if kind(e, "EndEvent") &&
      defs.any(fn(d) { kind(d, "TerminateEventDefinition") }) &&
      parent is Some(p) &&
      is_a(doc, p, "SubProcess") &&
      has_child(p, "multiInstanceLoopCharacteristics") {
      report(
        "no-multi-instance-termination", e, "Termination affects only this multi-instance iteration; other iterations are not canceled.",
      )
    }
    if kind(e, "SequenceFlow") {
      let source_id = node_ref(doc, e, "sourceRef")
      let target_id = node_ref(doc, e, "targetRef")
      let condition = own_child(e.node, @model.bpmn, "conditionExpression")
        .map(fn(c) { c.text() })
        .unwrap_or("")
      let key = (if source_id == "" { id(e) } else { source_id }) +
        "#" +
        (if target_id == "" { id(e) } else { target_id }) +
        "#" +
        condition
      if seen.contains(key) {
        report("no-duplicate-sequence-flows", e, "SequenceFlow is a duplicate")
        if !sources.contains(source_id) && doc.lookup(source_id) is Some(source) {
          sources[source_id] = true
          report(
            "no-duplicate-sequence-flows", source, "Duplicate outgoing sequence flows",
          )
        }
        if !targets.contains(target_id) && doc.lookup(target_id) is Some(target) {
          targets[target_id] = true
          report(
            "no-duplicate-sequence-flows", target, "Duplicate incoming sequence flows",
          )
        }
      }
      seen[key] = true
      if named && !has_condition(e) {
        let meaningful = doc
          .lookup(source_id)
          .map(fn(s) {
            node_ref(doc, s, "default") == id(e) ||
            (
              (kind(s, "ExclusiveGateway") || kind(s, "InclusiveGateway")) &&
              graph.outgoing.get(s.index).unwrap_or([]).length() > 1
            )
          })
          .unwrap_or(false)
        if !meaningful {
          report("superfluous-label", e, "Sequence flow has superfluous label")
        }
      }
    }
  }
  results
}
