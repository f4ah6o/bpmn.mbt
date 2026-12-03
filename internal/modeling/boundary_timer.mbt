///|
let max_boundary_timer_minutes = 1440

///|
fn standard_timer_element(
  doc : Document,
  entry : @model.Entry,
  name : String,
  type_name : String,
) -> Bool {
  guard entry.node.uri == @model.bpmn &&
    entry.node.get("nil", uri="http://www.w3.org/2001/XMLSchema-instance")
    is None &&
    entry.node.name_part == name &&
    kind(entry, type_name) else {
    return false
  }
  guard entry.node.get("type", uri="http://www.w3.org/2001/XMLSchema-instance")
    is Some(value) else {
    return true
  }
  // The index falls back to the tag type for an unknown xsi:type.
  let (prefix, local_name) = match value.trim(chars=" \t\r\n").split_once(":") {
    Some((prefix, local_name)) => {
      guard @model.valid_id(prefix.to_owned()) else { return false }
      (prefix.to_owned(), local_name.to_owned())
    }
    None => ("", value.trim(chars=" \t\r\n").to_owned())
  }
  entry.scope.get(prefix) == Some(@model.bpmn) &&
  doc.registry.xsi_type(@model.bpmn, local_name) == Some("bpmn:" + type_name)
}

///|
fn timer_local_reference(
  doc : Document,
  owner : @model.Entry,
  value : String,
) -> @model.Entry? {
  let value = value.trim(chars=" \t\r\n").to_owned()
  match value.split_once(":") {
    Some((prefix, local_name)) =>
      if !@model.valid_id(prefix.to_owned()) ||
        !@model.valid_id(local_name.to_owned()) ||
        doc.tree.root.get("targetNamespace").unwrap_or("") == "" {
        return None
      }
    None => if !@model.valid_id(value) { return None }
  }
  doc.resolve(owner, value)
}

///|
fn timer_reference_attribute(entry : @model.Entry, name : String) -> String? {
  guard entry.node.attributes.filter(a => a.name_part == name).length() == 1 else {
    return None
  }
  entry.node.get(name)
}

///|
fn timer_ref_spells(value : String, target_id : String) -> Bool {
  let value = value.trim(chars=" \t\r\n")
  match value.split_once(":") {
    Some((_, local_name)) => local_name == target_id[:]
    None => value == target_id[:]
  }
}

///|
fn has_timer_endpoint(
  doc : Document,
  flow : @model.Entry,
  name : String,
  boundary_id : String,
) -> Bool {
  flow.node.attributes.any(a => {
    a.name_part == name && timer_ref_spells(a.value, boundary_id)
  }) ||
  doc
  .children(flow)
  .any(child => {
    child.node.name_part == name &&
    timer_ref_spells(child.node.text(), boundary_id)
  })
}

///|
fn valid_timer_routes(doc : Document, boundary : @model.Entry) -> Bool {
  let boundary_id = id(boundary)
  let outgoing : Set[String] = Set([])
  for flow in doc.entries {
    guard flow.node.name_part == "sequenceFlow" || kind(flow, "SequenceFlow") else {
      continue
    }
    if @model_ops.inside_bpmn_metadata(doc, flow, (entry, name, type_name) => {
        standard_timer_element(doc, entry, name, type_name)
      }) {
      continue
    }
    // Inspect the spelling too so ambiguous or unresolved endpoints cannot
    // make a malformed incident flow disappear from the eligibility check.
    if has_timer_endpoint(doc, flow, "targetRef", boundary_id) {
      return false
    }
    guard has_timer_endpoint(doc, flow, "sourceRef", boundary_id) else {
      continue
    }
    guard standard_timer_element(doc, flow, "sequenceFlow", "SequenceFlow") &&
      @model.valid_id(id(flow)) &&
      flow.parent == boundary.parent &&
      !doc
      .children(flow)
      .any(child => {
        child.node.name_part == "sourceRef" ||
        child.node.name_part == "targetRef"
      }) &&
      timer_reference_attribute(flow, "sourceRef")
      .bind(value => timer_local_reference(doc, flow, value))
      .map(source => source.index) ==
      Some(boundary.index) &&
      timer_reference_attribute(flow, "targetRef").bind(value => {
        timer_local_reference(doc, flow, value)
      })
      is Some(target) &&
      target.parent == boundary.parent &&
      target.node.uri == @model.bpmn &&
      is_a(doc, target, "FlowNode") &&
      !kind(target, "StartEvent") &&
      !kind(target, "BoundaryEvent") &&
      timer_boolean(target, "triggeredByEvent", false) else {
      return false
    }
    outgoing.insert(id(flow))
  }
  let declared : Set[String] = Set([])
  for child in doc.children(boundary) {
    if child.node.name_part == "outgoing" {
      guard child.node.attributes.is_empty() &&
        child.node.children().is_empty() &&
        timer_local_reference(doc, child, child.node.text()) is Some(flow) &&
        outgoing.contains(id(flow)) &&
        !declared.contains(id(flow)) else {
        return false
      }
      declared.insert(id(flow))
    }
  }
  declared.is_empty() || declared.length() == outgoing.length()
}

///|
fn timer_boolean(entry : @model.Entry, name : String, expected : Bool) -> Bool {
  match entry.node.attributes.filter(a => a.name_part == name) {
    [] => true
    [a] =>
      a.uri == "" &&
      (match a.value.trim(chars=" \t\r\n") {
        "true" | "1" => expected
        "false" | "0" => !expected
        _ => false
      })
    _ => false
  }
}

///|
fn plain_timer_catch(
  doc : Document,
  event : @model.Entry,
  updating : Bool,
) -> Bool {
  // Keep authoring to the interrupting spelling shared by both engines and the renderer.
  let interrupting = match
    event.node.attributes.filter(a => a.name_part == "cancelActivity") {
    [] => true
    [a] => a.uri == "" && a.value == "true"
    _ => false
  }
  guard interrupting &&
    timer_boolean(event, "parallelMultiple", false) &&
    event.node.text().trim(chars=" \t\r\n").is_empty() &&
    !event.node.attributes.any(a => {
      a.name_part == "incoming" ||
      a.name_part == "outgoing" ||
      a.name_part == "eventDefinitionRef" ||
      a.name_part == "eventDefinitions" ||
      a.name_part == "eventDefinition" ||
      a.name_part.has_suffix("EventDefinition")
    }) else {
    return false
  }
  let mut previous = 0
  for child in doc.children(event) {
    guard child.node.uri == @model.bpmn &&
      child.node.get("type", uri="http://www.w3.org/2001/XMLSchema-instance")
      is None else {
      return false
    }
    let order = match child.node.name_part {
      "documentation" => 0
      "extensionElements" if previous == 0 &&
        child.node.text().trim(chars=" \t\r\n").is_empty() &&
        child.node
        .children()
        .all(node => node.uri != "" && node.uri != @model.bpmn) => 1
      "outgoing" => 2
      "timerEventDefinition" if updating &&
        previous < 3 &&
        kind(child, "TimerEventDefinition") => 3
      _ => return false
    }
    guard order >= previous else { return false }
    previous = order
  }
  !updating || previous == 3
}

///|
fn boundary_timer_target(
  doc : Document,
  event_id : String,
  updating~ : Bool = false,
) -> @model.Entry? {
  guard @model.valid_id(event_id) &&
    !doc.diagnostics.any(issue => issue.code == "duplicate-id") &&
    doc.lookup(event_id) is Some(event) &&
    standard_timer_element(doc, event, "boundaryEvent", "BoundaryEvent") &&
    plain_timer_catch(doc, event, updating) &&
    timer_reference_attribute(event, "attachedToRef") is Some(reference) &&
    timer_local_reference(doc, event, reference) is Some(host) &&
    standard_timer_element(doc, host, "userTask", "UserTask") &&
    host.parent == event.parent &&
    doc.parent(event) is Some(scope) &&
    @model.valid_id(id(scope)) else {
    return None
  }
  // Reject orphaned or misplaced flow scopes, even when their IDs resolve.
  for container = scope {
    if standard_timer_element(doc, container, "process", "Process") &&
      container.parent == Some(0) {
      return if valid_timer_routes(doc, event) { Some(event) } else { None }
    }
    guard standard_timer_element(doc, container, "subProcess", "SubProcess") &&
      doc.parent(container) is Some(parent) else {
      return None
    }
    continue parent
  }
}

///|
pub fn can_add_boundary_timer(doc : Document, id : String) -> Bool {
  boundary_timer_target(doc, id) is Some(_)
}

///|
fn valid_timer_minutes(minutes : String) -> Bool {
  guard !minutes.is_empty() && minutes.length() <= 4 && minutes[0] != '0' else {
    return false
  }
  let mut value = 0
  for digit in minutes {
    guard digit >= '0' && digit <= '9' else { return false }
    value = value * 10 + digit.to_int() - '0'.to_int()
  }
  value <= max_boundary_timer_minutes
}

///|
fn require_timer_minutes(id : String, minutes : String) -> Unit raise Failure {
  guard valid_timer_minutes(minutes) else {
    raise fail(
      "invalid-boundary-timer-minutes",
      "Enter a whole number of minutes from 1 to \{max_boundary_timer_minutes} using ASCII digits without leading zeros",
      id~,
    )
  }
}

///|
pub fn add_boundary_timer(
  doc : Document,
  id : String,
  minutes : String,
) -> Unit raise Failure {
  require_timer_minutes(id, minutes)
  guard boundary_timer_target(doc, id) is Some(event) else {
    raise fail(
      "unsupported-boundary-timer",
      "Select a plain interrupting Boundary Event attached to a local User Task",
      id~,
    )
  }
  let definition = model_node("timerEventDefinition")
  let duration = model_node("timeDuration")
  duration.set_text("PT" + minutes + "M")
  definition.append(duration)
  event.node.append(definition)
}

///|
fn editable_timer_duration(
  doc : Document,
  id : String,
) -> (@tree.Element, String)? {
  guard boundary_timer_target(doc, id, updating=true) is Some(event) else {
    return None
  }
  // The shared check already validates the QName's scope and moddle type.
  // Updating an existing timer also requires the schema's exact local name.
  if event.node.get("type", uri="http://www.w3.org/2001/XMLSchema-instance")
    is Some(value) {
    let value = value.trim(chars=" \t\r\n")
    let local_name = match value.split_once(":") {
      Some((_, local_name)) => local_name
      None => value
    }
    guard local_name == "tBoundaryEvent"[:] else { return None }
  }
  // Namespace declarations are stored separately from attributes.
  guard event.node.children().last() is Some(definition) &&
    definition.attributes.is_empty() &&
    definition.content.all(part => {
      match part {
        Child(_) => true
        Text(text) => text.trim(chars=" \t\r\n").is_empty()
        _ => false
      }
    }) &&
    definition.children() is [duration] &&
    duration.uri == @model.bpmn &&
    duration.name_part == "timeDuration" &&
    duration.attributes.is_empty() &&
    duration.content is [Text(value)] &&
    value is ['P', 'T', .. minutes, 'M'] else {
    return None
  }
  let minutes = minutes.to_owned()
  guard valid_timer_minutes(minutes) else { return None }
  Some((duration, minutes))
}

///|
pub fn boundary_timer_minutes(doc : Document, id : String) -> String? {
  editable_timer_duration(doc, id).map(pair => pair.1)
}

///|
pub fn update_boundary_timer(
  doc : Document,
  id : String,
  minutes : String,
) -> Bool raise Failure {
  require_timer_minutes(id, minutes)
  guard editable_timer_duration(doc, id) is Some((duration, current)) else {
    raise fail(
      "unsupported-boundary-timer",
      "Select an interrupting Boundary Event with a plain whole-minute duration",
      id~,
    )
  }
  if minutes == current {
    return false
  }
  duration.content[0] = Text("PT" + minutes + "M")
  true
}
