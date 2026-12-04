///|
using @graph {type Connections, connections, event_defs, has_condition}

///|
using @model_ops {children_of, id, is_a, is_true, kind, node_ref}

///|
using @model {type Diagnostic, type Document}

///|
fn inside_bpmn_metadata(doc : Document, entry : @model.Entry) -> Bool {
  @model_ops.inside_bpmn_metadata(doc, entry, (parent, name, type_name) => {
    parent.node.uri == @model.bpmn &&
    parent.node.name_part == name &&
    kind(parent, type_name)
  })
}

///|
fn execution_connections(doc : Document) -> Connections {
  // BPMN-looking metadata stays in the XML index but has no execution edges.
  let references = doc
    .references()
    .filter(reference => {
      kind(reference.owner, "SequenceFlow") &&
      reference.target is Some(target) &&
      !inside_bpmn_metadata(doc, reference.owner) &&
      !inside_bpmn_metadata(doc, target)
    })
  connections(references, from_endpoints=true)
}

///|
pub fn validate_simulation(
  doc : Document,
  process_id : String,
  start_id? : String,
) -> Array[Diagnostic] {
  let (_, issues) = validate_graph(doc, process_id, start_id)
  issues
}

///|
pub fn validate_graph(
  doc : Document,
  process_id : String,
  start_id : String?,
) -> (Connections, Array[Diagnostic]) {
  let graph = execution_connections(doc)
  let issues = []
  guard doc.lookup(process_id) is Some(process) &&
    kind(process, "Process") &&
    !inside_bpmn_metadata(doc, process) else {
    return (
      graph,
      [
        @model.diagnostic(
          "invalid-process",
          "Simulation requires a BPMN process",
          element_id=process_id,
        ),
      ],
    )
  }
  if doc.diagnostics.any(fn(d) {
      d.code == "duplicate-id" && d.element_id == Some(process_id)
    }) {
    issues.push(
      process.located(
        "duplicate-id",
        "Ambiguous simulation process",
        severity="error",
      ),
    )
  }
  fn inspect_scope(
    scope : @model.Entry,
    selected : String?,
    standard_scope : Bool,
  ) -> Unit {
    let starts = children_of(doc, scope, "StartEvent").filter(fn(e) {
      selected is None || selected == e.id()
    })
    if starts.length() != 1 || starts[0].id() is None {
      issues.push(
        scope.located(
          "simulation-start",
          "Select one identified start event",
          severity="error",
        ),
      )
    }
    for e in children_of(doc, scope, "FlowElement") {
      let passive = standard_scope && passive_data(doc, e)
      let reject = fn(message) {
        issues.push(
          e.located("simulation-unsupported", message, severity="error"),
        )
      }
      let invalid_id = match e.id() {
        None => !passive
        Some(element_id) =>
          doc.diagnostics.any(fn(d) {
            d.code == "duplicate-id" && d.element_id == Some(element_id)
          })
      }
      if invalid_id {
        reject("Simulation requires an unambiguous element ID")
      }
      if passive {
        continue
      }
      if kind(e, "SequenceFlow") {
        for endpoint in ["sourceRef", "targetRef"] {
          let target = doc.resolve_ref_attribute(e, endpoint)
          if !(target is Some(node) &&
            node.parent == e.parent &&
            is_a(doc, node, "FlowNode")) {
            reject(
              "Sequence flow requires a flow node in the same scope for " +
              endpoint,
            )
          }
        }
        continue
      }
      if is_a(doc, e, "SubProcess") {
        inspect_scope(
          e,
          None,
          standard_scope &&
          ["SubProcess", "AdHocSubProcess", "Transaction"].any(type_name => {
            standard_bpmn(doc, e, type_name, generic="flowElement")
          }),
        )
      }
      if unsupported(doc, e) ||
        !(is_a(doc, e, "Task") ||
        kind(e, "SubProcess") ||
        [
          "bpmn:ExclusiveGateway", "bpmn:ParallelGateway", "bpmn:StartEvent", "bpmn:EndEvent",
          "bpmn:IntermediateCatchEvent", "bpmn:IntermediateThrowEvent", "bpmn:BoundaryEvent",
          "bpmn:InclusiveGateway",
        ].contains(e.kind)) {
        reject("Unsupported execution semantics for " + e.kind)
        continue
      }
      let outgoing = graph.outgoing.get(e.index).unwrap_or([])
      let incoming = graph.incoming.get(e.index).unwrap_or([])
      if outgoing.any(fn(f) { f.parent != e.parent }) ||
        incoming.any(fn(f) { f.parent != e.parent }) {
        reject("Connected sequence flow belongs to another scope")
      }
      if kind(e, "IntermediateThrowEvent") &&
        !none_throw_route(doc, e, incoming, outgoing) {
        reject(
          "A none intermediate throw requires one unconditional incoming and one unconditional outgoing sequence flow",
        )
      }
      if task_default(doc, e, outgoing) is Err(_) {
        reject(invalid_task_default)
      }
      for reference in doc.references_from(e) {
        if reference.property == "incoming" || reference.property == "outgoing" {
          let endpoint = if reference.property == "incoming" {
            "targetRef"
          } else {
            "sourceRef"
          }
          if !(reference.target is Some(f) &&
            kind(f, "SequenceFlow") &&
            f.parent == e.parent &&
            node_ref(doc, f, endpoint) == id(e)) {
            reject("Invalid " + reference.property + " sequence flow")
          }
        }
        if reference.property == "eventDefinitionRef" &&
          reference.target is None {
          reject("Unresolved event definition")
        }
      }
      if kind(e, "EndEvent") {
        if !outgoing.is_empty() {
          reject("End event has outgoing flows")
        }
      } else if outgoing.is_empty() {
        reject("No outgoing sequence flow")
      }
      if kind(e, "BoundaryEvent") {
        if !incoming.is_empty() || boundary_host(doc, e) is None {
          reject(
            "A boundary timer needs no incoming flow and a supported activity in the same scope",
          )
        }
      }
      if kind(e, "StartEvent") &&
        !graph.incoming.get(e.index).unwrap_or([]).is_empty() {
        reject("Start event has incoming flows")
      }
      if !kind(e, "ExclusiveGateway") &&
        !kind(e, "InclusiveGateway") &&
        outgoing.any(has_condition) {
        reject("Conditional flows require an exclusive or inclusive gateway")
      }
      if kind(e, "SubProcess") {
        if !expanded(doc, e) || outgoing.length() != 1 {
          reject("Subprocess requires expanded notation and one outgoing flow")
        }
      }
    }
  }
  inspect_scope(
    process,
    start_id,
    process.parent == Some(0) &&
    standard_bpmn(doc, doc.entries[0], "Definitions") &&
    standard_bpmn(doc, process, "Process", generic="rootElement"),
  )
  (graph, issues)
}

///|
fn standard_flow_element_head(doc : Document) -> Bool {
  let name = "bpmn:FlowElement"
  doc.registry.type_for(@model.bpmn, "flowElement") == name &&
  doc.registry.type_by_name(name) is Some(head) &&
  head.uri == @model.bpmn &&
  head.tag == "flowElement" &&
  head.xsi_name == "tFlowElement"
}

///|
fn passive_data(doc : Document, entry : @model.Entry) -> Bool {
  let generic = entry.node.uri == @model.bpmn &&
    entry.node.name_part == "flowElement"
  guard !generic || standard_flow_element_head(doc) else { return false }
  if ["DataObject", "DataObjectReference"].any(type_name => {
      standard_bpmn(doc, entry, type_name, generic="flowElement")
    }) {
    return !is_a(doc, entry, "FlowNode")
  }
  // The model can retain the substitution head for a whitespace-padded QName.
  // Resolve it here only to decide whether this artifact needs execution.
  let xsi = "http://www.w3.org/2001/XMLSchema-instance"
  guard generic &&
    entry.kind == "bpmn:FlowElement" &&
    entry.node.get("nil", uri=xsi) is None &&
    entry.node.get("type", uri=xsi) is Some(value) &&
    scoped_type_name(entry, value, @model.bpmn) is Some(schema_type) else {
    return false
  }
  let (target, tag) = match schema_type {
    "tDataObject" => ("bpmn:DataObject", "dataObject")
    "tDataObjectReference" =>
      ("bpmn:DataObjectReference", "dataObjectReference")
    _ => return false
  }
  guard doc.registry.type_by_name(target) is Some(declaration) else {
    return false
  }
  declaration.uri == @model.bpmn &&
  declaration.tag == tag &&
  declaration.xsi_name == schema_type &&
  doc.registry.xsi_type(@model.bpmn, schema_type) == Some(target) &&
  doc.registry.type_for(@model.bpmn, tag) == target &&
  doc.registry.is_a(target, "bpmn:FlowElement") &&
  !doc.registry.is_a(target, "bpmn:FlowNode")
}

///|
fn standard_bpmn(
  doc : Document,
  entry : @model.Entry,
  type_name : String,
  generic? : String,
) -> Bool {
  let xsi = "http://www.w3.org/2001/XMLSchema-instance"
  let tag = type_name[:1].to_owned().to_lower() + type_name[1:].to_owned()
  let schema_type = "t" + type_name
  guard entry.node.uri == @model.bpmn &&
    kind(entry, type_name) &&
    entry.node.get("nil", uri=xsi) is None &&
    doc.registry.type_by_name(entry.kind) is Some(declaration) &&
    declaration.uri == @model.bpmn &&
    declaration.tag == tag &&
    declaration.xsi_name == schema_type else {
    return false
  }
  let name = entry.node.name_part
  // An abstract substitution head needs an explicit concrete XSD type.
  match entry.node.get("type", uri=xsi) {
    Some(value) =>
      (name == tag || generic == Some(name)) &&
      scoped_type_name(entry, value, @model.bpmn) == Some(schema_type) &&
      doc.registry.xsi_type(@model.bpmn, schema_type) == Some(entry.kind)
    None => name == tag && doc.registry.type_for(@model.bpmn, tag) == entry.kind
  }
}

///|
let invalid_task_default : String = "Task default must reference an unambiguous outgoing sequence flow in the same scope"

///|
fn standard_task_head(doc : Document) -> Bool {
  let name = "bpmn:Task"
  doc.registry.type_for(@model.bpmn, "task") == name &&
  doc.registry.type_by_name(name) is Some(head) &&
  head.uri == @model.bpmn &&
  head.tag == "task" &&
  head.xsi_name == "tTask"
}

///|
let standard_task_names : Array[String] = [
  "Task", "BusinessRuleTask", "ManualTask", "ReceiveTask", "ScriptTask", "SendTask",
  "ServiceTask", "UserTask",
]

///|
fn standard_padded_task_type(doc : Document, task : @model.Entry) -> Bool {
  // A padded xsi:type can leave the standard task head indexed as Task.
  // Resolve the subtype for default routing without changing the indexed kind.
  let xsi = "http://www.w3.org/2001/XMLSchema-instance"
  guard kind(task, "Task") &&
    task.node.uri == @model.bpmn &&
    task.node.name_part == "task" &&
    standard_task_head(doc) &&
    task.node.get("nil", uri=xsi) is None &&
    task.node.get("type", uri=xsi) is Some(value) &&
    value.trim(chars=" \t\r\n").length() < value.length() &&
    scoped_type_name(task, value, @model.bpmn) is Some(schema_type) else {
    return false
  }
  guard standard_task_names
    .iter()
    .find_first(name => name != "Task" && "t" + name == schema_type)
    is Some(name) else {
    return false
  }
  let target = "bpmn:" + name
  // Registry keys can be replaced even when the replacement keeps the BPMN
  // tag, xsi:type, and Task ancestry used by the checks below.
  guard !doc.extensions.any(descriptor => {
    guard descriptor is Object(fields) &&
      fields.get("types") is Some(Array(types)) else {
      return false
    }
    let bpmn_prefix = fields.get("prefix") is Some(String("bpmn"))
    types.any(entry => {
      guard entry is Object(entry_fields) &&
        entry_fields.get("name") is Some(String(key)) else {
        return false
      }
      key == "bpmn:Task" ||
      key == target ||
      (bpmn_prefix && (key == "Task" || key == name))
    })
  }) else {
    return false
  }
  let tag = name[:1].to_owned().to_lower() + name[1:].to_owned()
  guard doc.registry.type_by_name(target) is Some(declaration) else {
    return false
  }
  declaration.uri == @model.bpmn &&
  declaration.tag == tag &&
  declaration.xsi_name == schema_type &&
  doc.registry.xsi_type(@model.bpmn, schema_type) == Some(target) &&
  doc.registry.type_for(@model.bpmn, tag) == target &&
  doc.registry.is_a(target, "bpmn:Task")
}

///|
fn standard_task(doc : Document, task : @model.Entry) -> Bool {
  guard is_a(doc, task, "Task") && task.kind.split_once(":") is Some((_, name)) else {
    return false
  }
  let name = name.to_owned()
  guard standard_task_names.contains(name) else { return false }
  let generic = match task.node.name_part {
    "flowElement" if standard_flow_element_head(doc) => Some("flowElement")
    "task" if name != "Task" && standard_task_head(doc) => Some("task")
    _ => None
  }
  standard_bpmn(doc, task, name, generic?) ||
  standard_padded_task_type(doc, task)
}

///|
fn task_default(
  doc : Document,
  task : @model.Entry,
  outgoing : Array[@model.Entry],
) -> Result[@model.Entry?, Unit] {
  guard task.node.get("default") is Some(value) && standard_task(doc, task) else {
    return Ok(None)
  }
  let normalized = value.trim(chars=" \t\r\n").to_owned()
  if normalized.split_once(":") is Some((prefix, _)) &&
    !@model.valid_id(prefix.to_owned()) {
    return Err(())
  }
  guard doc.resolve(task, normalized) is Some(flow) &&
    flow.parent == task.parent &&
    outgoing.any(edge => edge.index == flow.index) &&
    @model.valid_id(id(flow)) &&
    !doc.diagnostics.any(issue => {
      issue.code == "duplicate-id" && issue.element_id == flow.id()
    }) else {
    return Err(())
  }
  let generic = if flow.node.name_part == "flowElement" &&
    standard_flow_element_head(doc) {
    Some("flowElement")
  } else {
    None
  }
  guard standard_bpmn(doc, flow, "SequenceFlow", generic?) else {
    return Err(())
  }
  Ok(Some(flow))
}

///|
fn standard_element(
  doc : Document,
  entry : @model.Entry,
  uri : String,
  name : String,
  canonical_kind : String,
) -> Bool {
  let xsi = "http://www.w3.org/2001/XMLSchema-instance"
  // These BPMN declarations are non-nillable, even for xsi:nil="false".
  guard entry.node.uri == uri &&
    entry.node.name_part == name &&
    entry.kind == canonical_kind &&
    entry.node.get("nil", uri=xsi) is None else {
    return false
  }
  guard entry.node.get("type", uri=xsi) is Some(value) else { return true }
  // The index falls back to the tag type when xsi:type cannot be resolved.
  scoped_type_name(entry, value, uri).bind(local_name => {
    doc.registry.xsi_type(uri, local_name)
  }) ==
  Some(canonical_kind)
}

///|
fn scoped_type_name(
  entry : @model.Entry,
  value : String,
  uri : String,
) -> String? {
  let value = value.trim(chars=" \t\r\n")
  let (prefix, local_name) = match value.split_once(":") {
    Some((prefix, local_name)) => {
      let prefix = prefix.to_owned()
      guard @model.valid_id(prefix) else { return None }
      (prefix, local_name.to_owned())
    }
    None => ("", value.to_owned())
  }
  if entry.scope.get(prefix) == Some(uri) {
    Some(local_name)
  } else {
    None
  }
}

///|
fn standard_di(doc : Document, entry : @model.Entry, name : String) -> Bool {
  standard_element(doc, entry, @model.bpmndi, name, "bpmndi:" + name)
}

///|
pub fn expanded(doc : Document, entry : @model.Entry) -> Bool {
  // The index includes opaque XML. Only direct children in the root DI
  // hierarchy describe subprocess views.
  guard doc.entries.get(0) is Some(root) &&
    standard_element(doc, root, @model.bpmn, "definitions", "bpmn:Definitions") else {
    return true
  }
  let mut has_view = false
  for diagram in doc.children(root) {
    guard standard_di(doc, diagram, "BPMNDiagram") else { continue }
    for plane in doc.children(diagram) {
      guard standard_di(doc, plane, "BPMNPlane") else { continue }
      for shape in doc.children(plane) {
        guard standard_di(doc, shape, "BPMNShape") &&
          shape.node.get("bpmnElement") is Some(reference) &&
          doc.resolve(shape, reference.trim(chars=" \t\r\n").to_owned())
          is Some(target) &&
          target.index == entry.index else {
          continue
        }
        let value = shape.node
          .get("isExpanded")
          .unwrap_or("")
          .trim(chars=" \t\r\n")
        if value == "true" || value == "1" {
          return true
        }
        has_view = true
      }
    }
  }
  !has_view
}

///|
// Whitelist the XML shape, not just the known event definitions: unresolved,
// opaque or extension children and attributes may carry execution semantics.
fn standard_none_throw(doc : Document, event : @model.Entry) -> Bool {
  let xsi = "http://www.w3.org/2001/XMLSchema-instance"
  let generic = if standard_flow_element_head(doc) {
    Some("flowElement")
  } else {
    None
  }
  guard event.parent is Some(parent) &&
    doc.entries.get(parent) is Some(process) &&
    process.parent == Some(0) &&
    standard_bpmn(doc, doc.entries[0], "Definitions") &&
    standard_bpmn(doc, process, "Process", generic="rootElement") &&
    standard_bpmn(doc, event, "IntermediateThrowEvent", generic?) &&
    doc.registry.type_for(@model.bpmn, "intermediateThrowEvent") == event.kind &&
    @model.valid_id(id(event)) &&
    !simulation_types_replaced(doc, [
      "Definitions", "Process", "BaseElement", "FlowElement", "FlowNode", "Event",
      "ThrowEvent", "IntermediateThrowEvent", "SequenceFlow",
    ]) &&
    event.node.attributes.all(attr => {
      (attr.uri == "" && ["id", "name"].contains(attr.name_part)) ||
      (attr.uri == xsi && attr.name_part == "type")
    }) else {
    return false
  }
  event.node.content.all(content => {
    match content {
      Child(node) =>
        node.uri == @model.bpmn &&
        ["documentation", "incoming", "outgoing"].contains(node.name_part)
      Text(value) | CData(value) => value.trim(chars=" \t\r\n").is_empty()
      Comment(_) => true
      _ => false
    }
  })
}

///|
fn none_throw_route(
  doc : Document,
  event : @model.Entry,
  incoming : Array[@model.Entry],
  outgoing : Array[@model.Entry],
) -> Bool {
  guard incoming is [before] &&
    outgoing is [after] &&
    before.index != after.index else {
    return false
  }
  let generic = if standard_flow_element_head(doc) {
    Some("flowElement")
  } else {
    None
  }
  let xsi = "http://www.w3.org/2001/XMLSchema-instance"
  for flow in [before, after] {
    guard flow.parent == event.parent &&
      @model.valid_id(id(flow)) &&
      standard_bpmn(doc, flow, "SequenceFlow", generic?) &&
      doc.registry.type_for(@model.bpmn, "sequenceFlow") == flow.kind &&
      flow.node.attributes.all(attr => {
        (
          attr.uri == "" &&
          ["id", "name", "sourceRef", "targetRef", "isImmediate"].contains(
            attr.name_part,
          )
        ) ||
        (attr.uri == xsi && attr.name_part == "type")
      }) &&
      doc
      .children(flow)
      .all(child => {
        child.node.uri == @model.bpmn && child.node.name_part == "documentation"
      }) else {
      return false
    }
  }
  for (name, flow) in [("incoming", before), ("outgoing", after)] {
    let markers = doc
      .children(event)
      .filter(child => {
        child.node.uri == @model.bpmn && child.node.name_part == name
      })
    match markers {
      [] => ()
      [marker] =>
        if !(marker.node.attributes.is_empty() &&
          doc.children(marker).is_empty() &&
          doc.resolve(
            marker,
            marker.node.text().trim(chars=" \t\r\n").to_owned(),
          )
          is Some(target) &&
          target.index == flow.index) {
          return false
        }
      _ => return false
    }
  }
  true
}

///|
pub fn unsupported(doc : Document, e : @model.Entry) -> Bool {
  [
    "bpmn:ComplexGateway", "bpmn:EventBasedGateway", "bpmn:CallActivity", "bpmn:AdHocSubProcess",
    "bpmn:Transaction",
  ].contains(e.kind) ||
  (kind(e, "IntermediateThrowEvent") && !standard_none_throw(doc, e)) ||
  (kind(e, "BoundaryEvent") && boundary_host(doc, e) is None) ||
  is_true(doc, e, "triggeredByEvent") ||
  is_true(doc, e, "isForCompensation") ||
  doc.children(e).any(fn(child) { is_a(doc, child, "LoopCharacteristics") }) ||
  (
    (kind(e, "StartEvent") || kind(e, "EndEvent")) &&
    !event_defs(doc, e).is_empty()
  )
}

///|
pub fn boundary_host(doc : Document, boundary : @model.Entry) -> @model.Entry? {
  guard kind(boundary, "BoundaryEvent") &&
    !inside_bpmn_metadata(doc, boundary) &&
    event_defs(doc, boundary) is [timer] &&
    kind(timer, "TimerEventDefinition") &&
    doc.resolve_ref_attribute(boundary, "attachedToRef") is Some(host) &&
    host.parent == boundary.parent &&
    (is_a(doc, host, "Task") || kind(host, "SubProcess")) else {
    return None
  }
  Some(host)
}

///|
fn inline_boundary_timer(
  doc : Document,
  boundary : @model.Entry,
  allow_event_head~ : Bool = false,
) -> @model.Entry? {
  let generic = if allow_event_head && boundary.node.name_part == "event" {
    "event"
  } else {
    "flowElement"
  }
  // An explicit xsi:type can resolve even when the physical tag is shadowed.
  guard standard_bpmn(doc, boundary, "BoundaryEvent", generic~) &&
    (if boundary.node.name_part == "flowElement" {
      standard_flow_element_head(doc)
    } else {
      doc.registry.type_for(@model.bpmn, "boundaryEvent") == boundary.kind
    }) &&
    event_defs(doc, boundary) is [timer] &&
    timer.parent == Some(boundary.index) &&
    standard_bpmn(doc, timer, "TimerEventDefinition", generic="eventDefinition") &&
    (if timer.node.name_part == "eventDefinition" {
      doc.registry.type_for(@model.bpmn, "eventDefinition") ==
      "bpmn:EventDefinition"
    } else {
      doc.registry.type_for(@model.bpmn, "timerEventDefinition") == timer.kind
    }) &&
    !doc
    .children(boundary)
    .any(child => {
      child.node.uri == @model.bpmn &&
      child.node.name_part == "eventDefinitionRef"
    }) &&
    !boundary.node.attributes.any(attr => {
      (attr.uri == "" || attr.uri == @model.bpmn) &&
      attr.name_part == "eventDefinitionRef"
    }) else {
    return None
  }
  Some(timer)
}

///|
fn standard_boundary_timer_head(
  doc : Document,
  entry : @model.Entry,
  name : String,
  tag : String,
) -> Bool {
  let key = "bpmn:" + name
  let schema_type = "t" + name
  doc.registry.type_for(@model.bpmn, tag) == key &&
  doc.registry.xsi_type(@model.bpmn, schema_type) == Some(key) &&
  doc.registry.type_by_name(key) is Some(head) &&
  head.uri == @model.bpmn &&
  head.tag == tag &&
  head.xsi_name == schema_type &&
  doc.registry.is_a(entry.kind, key)
}

///|
pub fn boundary_non_interrupting(
  doc : Document,
  boundary : @model.Entry,
) -> Bool {
  let raw = boundary.node.get("cancelActivity").unwrap_or("")
  if raw == "false" || raw == "0" {
    return true
  }
  guard raw.trim(chars=" \t\r\n") is ("false" | "0") &&
    boundary.node.attributes.any(attr => {
      attr.qualified == "cancelActivity" && attr.uri == ""
    }) &&
    inline_boundary_timer(doc, boundary, allow_event_head=true) is Some(timer) &&
    timer.property == "eventDefinitions" else {
    return false
  }
  // The padding rule requires the effective declarations, including the heads
  // used by xsi:type substitutions. Keep the literal-duration policy separate.
  let names = ["BoundaryEvent", "TimerEventDefinition"]
  if boundary.node.name_part == "flowElement" {
    guard standard_boundary_timer_head(
      doc, boundary, "FlowElement", "flowElement",
    ) else {
      return false
    }
    names.push("FlowElement")
  } else if boundary.node.name_part == "event" {
    guard standard_boundary_timer_head(doc, boundary, "Event", "event") else {
      return false
    }
    names.push("Event")
  }
  if timer.node.name_part == "eventDefinition" {
    guard standard_boundary_timer_head(
      doc, timer, "EventDefinition", "eventDefinition",
    ) else {
      return false
    }
    names.push("EventDefinition")
  }
  doc.registry.type_for(@model.bpmn, "boundaryEvent") == boundary.kind &&
  doc.registry.type_for(@model.bpmn, "timerEventDefinition") == timer.kind &&
  doc.registry.xsi_type(@model.bpmn, "tBoundaryEvent") == Some(boundary.kind) &&
  doc.registry.xsi_type(@model.bpmn, "tTimerEventDefinition") ==
  Some(timer.kind) &&
  !simulation_types_replaced(doc, names) &&
  doc.registry
  .properties(boundary.kind)
  .any(property => {
    property.uri == @model.bpmn &&
    property.name == "cancelActivity" &&
    property.kind == "Boolean" &&
    property.attribute &&
    !property.reference &&
    !property.identifier &&
    !property.many &&
    !property.body &&
    property.override_name == "" &&
    property.override_type == "" &&
    property.default_value is Some(True) &&
    doc.attribute_uri(boundary, property) == ""
  })
}

///|
pub fn literal_boundary_duration(
  doc : Document,
  boundary : @model.Entry,
) -> Bool {
  guard inline_boundary_timer(doc, boundary) is Some(timer) else {
    return false
  }
  // BPMN metadata can accompany the timer. Any other child must be the
  // single time spec, including when foreign lookalikes are present.
  let specs = doc
    .children(timer)
    .filter(child => {
      !standard_bpmn(doc, child, "Documentation") &&
      !standard_bpmn(doc, child, "ExtensionElements")
    })
  // The duration property has no direct tag mapping in the standard registry.
  guard specs is [duration] &&
    duration.node.uri == @model.bpmn &&
    duration.node.name_part == "timeDuration" &&
    doc.registry.type_for(@model.bpmn, "timeDuration") == "" &&
    duration.node.children().is_empty() &&
    doc.registry
    .properties(timer.kind)
    .any(property => {
      property.uri == @model.bpmn &&
      property.name == "timeDuration" &&
      property.kind == "bpmn:Expression" &&
      !property.attribute &&
      !property.body &&
      !property.reference
    }) &&
    timer.node.text().trim(chars=" \t\r\n").is_empty() else {
    return false
  }
  let xsi = "http://www.w3.org/2001/XMLSchema-instance"
  // A canonical BPMN expression type may carry literal text. Language,
  // resource, and other attributes may change how that text is interpreted.
  guard duration.node.attributes.all(attr => {
    (attr.uri == "" && attr.name_part == "id") ||
    (attr.uri == xsi && attr.name_part == "type")
  }) else {
    return false
  }
  let canonical_types = ["BoundaryEvent", "TimerEventDefinition", "Expression"]
  if boundary.node.name_part == "flowElement" {
    canonical_types.push("FlowElement")
  }
  if timer.node.name_part == "eventDefinition" {
    canonical_types.push("EventDefinition")
  }
  let expression = "bpmn:Expression"
  if duration.node.get("type", uri=xsi) is Some(value) {
    guard scoped_type_name(duration, value, @model.bpmn) is Some(schema_type) else {
      return false
    }
    let kind = match schema_type {
      "tExpression" => expression
      "tFormalExpression" => "bpmn:FormalExpression"
      _ => return false
    }
    // A padded canonical QName can leave the entry indexed as the slot's
    // declared Expression. Recognize it here without changing that index.
    guard doc.registry.xsi_type(@model.bpmn, schema_type) == Some(kind) &&
      (
        duration.kind == kind ||
        (
          duration.kind == expression &&
          value.trim(chars=" \t\r\n").length() < value.length()
        )
      ) else {
      return false
    }
    if schema_type == "tFormalExpression" {
      canonical_types.push("FormalExpression")
    }
  } else {
    guard duration.kind == expression else { return false }
  }
  !simulation_types_replaced(doc, canonical_types) &&
  literal_duration(duration.node.text().trim(chars=" \t\r\n"))
}

///|
fn simulation_types_replaced(doc : Document, names : Array[String]) -> Bool {
  // A replacement can keep the same tag, xsi:type, or property declaration.
  doc.extensions.any(descriptor => {
    guard descriptor is Object(fields) &&
      fields.get("types") is Some(Array(types)) else {
      return false
    }
    let bpmn_prefix = fields.get("prefix") is Some(String("bpmn"))
    types.any(entry => {
      guard entry is Object(entry_fields) &&
        entry_fields.get("name") is Some(String(key)) else {
        return false
      }
      names.any(name => key == "bpmn:" + name || (bpmn_prefix && key == name))
    })
  })
}

///|
// Recognize positive literal durations with ordered date and time units.
// Only seconds may have a fraction. Check positivity without converting digits.
fn literal_duration(value : StringView) -> Bool {
  let body = match value {
    ['P', .. body] => body
    _ => return false
  }
  let mut time = false
  let mut last_unit = 0
  let mut digits = false
  let mut fraction = false
  let mut nonzero = false
  for char in body {
    if char >= '0' && char <= '9' {
      digits = true
      nonzero = nonzero || char != '0'
      continue
    }
    if char == '.' && time && digits && !fraction {
      fraction = true
      digits = false
      continue
    }
    if char == 'T' && !time && !digits && !fraction {
      time = true
      continue
    }
    guard digits else { return false }
    let unit = match (time, char) {
      (false, 'Y') => 1
      (false, 'M') => 2
      (false, 'D') => 3
      (true, 'H') => 4
      (true, 'M') => 5
      (true, 'S') => 6
      _ => return false
    }
    guard unit > last_unit && (!fraction || char == 'S') else { return false }
    last_unit = unit
    digits = false
    fraction = false
  }
  nonzero && !digits && !fraction && last_unit > (if time { 3 } else { 0 })
}

///|
pub(all) enum Routing {
  Waiting(String, String)
  Advance(Array[@model.Entry])
}

///|
pub fn choose_flows(
  doc : Document,
  node : @model.Entry,
  outgoing : Array[@model.Entry],
  choice : String?,
) -> Routing raise @model.Failure {
  let exclusive = kind(node, "ExclusiveGateway")
  if outgoing.is_empty() {
    return Waiting("simulation-dead-end", "No outgoing sequence flow")
  }
  if !exclusive && outgoing.any(has_condition) {
    return Waiting(
      "simulation-unsupported", "Conditional flows require an explicit gateway choice",
    )
  }
  let flows = if exclusive &&
    (outgoing.length() > 1 || outgoing.any(has_condition)) {
    guard choice is Some(flow_id) else {
      return Waiting(
        "simulation-choice",
        "Choose an outgoing flow: " + outgoing.map(id).join(", "),
      )
    }
    guard outgoing.iter().find_first(fn(f) { f.id() == Some(flow_id) })
      is Some(flow) else {
      raise @model_ops.fail(
        "invalid-choice",
        "Choice is not an outgoing flow",
        id=flow_id,
      )
    }
    [flow]
  } else {
    match task_default(doc, node, outgoing) {
      Ok(Some(default_flow)) if outgoing.length() > 1 =>
        outgoing.filter(flow => flow.index != default_flow.index)
      Ok(_) => outgoing
      Err(_) => return Waiting("simulation-unsupported", invalid_task_default)
    }
  }
  if flows.any(fn(f) { node_ref(doc, f, "targetRef") == "" }) {
    return Waiting(
      "simulation-missing-target", "Outgoing flow requires a local target",
    )
  }
  Advance(flows)
}
