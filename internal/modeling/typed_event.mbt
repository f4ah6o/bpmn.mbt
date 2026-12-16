///|
/// Set a single inline event trigger. Never replace authored extension data
/// or silently discard multiple definitions and external references.
pub fn set_event_definition(
  doc : Document,
  event : @model.Entry,
  definition_type : String,
  value : String,
) -> Unit raise Failure {
  let tag = event_tag(doc, event, definition_type)
  let definitions = doc
    .children(event)
    .filter(e => is_a(doc, e, "EventDefinition"))
  if own_child(event.node, @model.bpmn, "eventDefinitionRef") is Some(_) ||
    definitions.length() > 1 ||
    definitions.any(e => !kind(e, definition_type)) {
    raise fail(
      "ambiguous-event-definition",
      "Cannot replace a different, multiple or referenced event definition",
      id=id(event),
    )
  }
  let node = match definitions {
    [existing] => {
      if doc
        .references()
        .any(r => {
          r.property == "eventDefinitionRef" &&
          r.target.map(t => t.index) == Some(existing.index)
        }) {
        raise fail(
          "ambiguous-event-definition",
          "The inline trigger is shared by other events",
          id=id(event),
        )
      }
      existing.node
    }
    _ => {
      let node = model_node(tag)
      event.node.append(node)
      node
    }
  }
  write_trigger(doc, event, node, definition_type, value, "timeDuration")
}

///|
fn event_tag(
  doc : Document,
  event : @model.Entry,
  definition_type : String,
) -> String raise Failure {
  let catch_event = is_a(doc, event, "CatchEvent")
  let throw_event = is_a(doc, event, "ThrowEvent")
  let start = kind(event, "StartEvent")
  let boundary = kind(event, "BoundaryEvent")
  let end = kind(event, "EndEvent")
  let event_subprocess = start &&
    doc
    .parent(event)
    .map(p => is_a(doc, p, "SubProcess") && is_true(doc, p, "triggeredByEvent"))
    .unwrap_or(false)
  if start &&
    doc.parent(event).map(p => is_a(doc, p, "SubProcess")).unwrap_or(false) &&
    !event_subprocess {
    raise fail(
      "invalid-event-definition",
      "Only event subprocesses can have a typed start event",
      id=id(event),
    )
  }
  let transaction = if boundary {
    doc.resolve(event, attr(event, "attachedToRef"))
  } else {
    doc.parent(event)
  }
  let allowed = match definition_type {
    "TimerEventDefinition" | "ConditionalEventDefinition" => catch_event
    "MessageEventDefinition" | "SignalEventDefinition" =>
      catch_event || throw_event
    "CancelEventDefinition" =>
      (boundary || end) &&
      transaction.map(p => kind(p, "Transaction")).unwrap_or(false)
    "ErrorEventDefinition" => end || boundary || event_subprocess
    "CompensateEventDefinition" | "EscalationEventDefinition" =>
      boundary || event_subprocess || throw_event
    "TerminateEventDefinition" => end
    "LinkEventDefinition" =>
      kind(event, "IntermediateCatchEvent") ||
      kind(event, "IntermediateThrowEvent")
    _ => false
  }
  guard allowed &&
    doc.registry.type_by_name("bpmn:" + definition_type) is Some(schema) else {
    raise fail(
      "invalid-event-definition",
      "The event does not support this trigger",
      id=id(event),
    )
  }
  if (
      definition_type == "ErrorEventDefinition" ||
      definition_type == "CancelEventDefinition"
    ) &&
    (
      (boundary && attr(event, "cancelActivity") is ("false" | "0")) ||
      (start && attr(event, "isInterrupting") is ("false" | "0"))
    ) {
    raise fail(
      "invalid-event-definition",
      "This trigger must be interrupting",
      id=id(event),
    )
  }
  schema.tag
}

///|
fn write_trigger(
  doc : Document,
  event : @model.Entry,
  node : @tree.Element,
  definition_type : String,
  value : String,
  timer_kind : String,
) -> Unit raise Failure {
  let blank = value.trim().is_empty()
  match definition_type {
    "TimerEventDefinition" | "ConditionalEventDefinition" => {
      let tag = if definition_type == "TimerEventDefinition" {
        timer_kind
      } else {
        "condition"
      }
      if blank ||
        ["timeDate", "timeCycle", "timeDuration"].any(other => {
          other != tag && own_child(node, @model.bpmn, other) is Some(_)
        }) {
        raise fail(
          "invalid-event-definition",
          "Expected a duration or a condition and no competing expression",
          id=id(event),
        )
      }
      let expression = match own_child(node, @model.bpmn, tag) {
        Some(expression) => expression
        None => {
          let expression = model_node(tag)
          node.append(expression)
          expression
        }
      }
      if !expression.children().is_empty() {
        raise fail(
          "invalid-event-definition",
          "Cannot overwrite a structured expression",
          id=id(event),
        )
      }
      expression.set_text(value)
    }
    "LinkEventDefinition" => {
      if blank {
        raise fail(
          "invalid-event-definition",
          "A link name is required",
          id=id(event),
        )
      }
      node.set("name", value)
    }
    "CancelEventDefinition" | "TerminateEventDefinition" =>
      if !blank {
        raise fail(
          "invalid-event-definition",
          "This trigger has no value",
          id=id(event),
        )
      }
    _ => {
      let (property, expected) = match definition_type {
        "MessageEventDefinition" => ("messageRef", "Message")
        "SignalEventDefinition" => ("signalRef", "Signal")
        "ErrorEventDefinition" => ("errorRef", "Error")
        "EscalationEventDefinition" => ("escalationRef", "Escalation")
        _ => ("activityRef", "Activity")
      }
      if !blank {
        if !is_a(doc, required(doc, value), expected) {
          raise fail(
            "invalid-event-definition",
            "Incorrect event reference type",
            id=id(event),
          )
        }
        node.set(property, value)
      }
    }
  }
}

///|
/// Edit exactly one trigger or clear all, leaving root definitions intact.
/// Inline definitions sort before eventDefinitionRef per the schema.
pub fn edit_event_definition(
  doc : Document,
  event : @model.Entry,
  action : String,
  index : Int32,
  definition_type : String,
  value : String,
  timer_kind : String,
  ref_id : String,
  parallel : Bool?,
) -> Unit raise Failure {
  fn invalid(reason : String) -> Failure {
    fail("invalid-event-definition", reason, id=id(event))
  }
  guard is_a(doc, event, "CatchEvent") || is_a(doc, event, "ThrowEvent") else {
    raise invalid("Expected a catch or throw event")
  }
  let is_ref = fn(node : @tree.Element) {
    node.uri == @model.bpmn && node.name_part == "eventDefinitionRef"
  }
  let triggers = doc
    .children(event)
    .filter(e => is_a(doc, e, "EventDefinition") || is_ref(e.node))
  let indexed = action == "replace" || action == "remove"
  let writes = action == "replace" || action == "add"
  if (!indexed && action != "clear" && action != "add") ||
    (indexed && (index < 0 || index >= triggers.length())) ||
    (!indexed && index != -1) ||
    (
      !writes &&
      (definition_type != "" || ref_id != "" || timer_kind != "" || value != "")
    ) {
    raise invalid(
      "Expected add, clear, or an existing zero-based index for replace or remove",
    )
  }
  let total = (if action == "clear" { 0 } else { triggers.length() }) +
    (if writes { 1 } else { 0 }) -
    (if indexed { 1 } else { 0 })
  if total == 0 &&
    (
      kind(event, "BoundaryEvent") ||
      kind(event, "IntermediateCatchEvent") ||
      (
        kind(event, "StartEvent") &&
        doc
        .parent(event)
        .map(p => is_true(doc, p, "triggeredByEvent"))
        .unwrap_or(false)
      )
    ) {
    raise invalid("This event requires a trigger")
  }
  let mut position = event.node.content.length()
  for i, entry in triggers {
    if action != "clear" && index != i {
      continue
    }
    if !is_ref(entry.node) &&
      doc
      .references()
      .any(r => {
        r.target.map(t => descendant(doc, t, entry)).unwrap_or(false) &&
        !descendant(doc, r.owner, entry)
      }) {
      raise invalid("Cannot discard a definition referenced elsewhere")
    }
    if !is_ref(entry.node) &&
      doc.entries.any(e => {
        descendant(doc, e, entry) && kind(e, "ExtensionElements")
      }) {
      raise invalid("Cannot discard extension data on a trigger")
    }
    guard event.node.content.search_by(item => {
        match item {
          @tree.Child(c) => physical_equal(c.content, entry.node.content)
          _ => false
        }
      })
      is Some(slot) else {
      raise invalid("Missing trigger slot")
    }
    position = slot
    ignore(event.node.content.remove(slot))
  }
  if parallel is Some(flag) {
    guard total >= 2 && is_a(doc, event, "CatchEvent") else {
      raise invalid(
        "Parallel multiple requires a catch event with at least two definitions",
      )
    }
    event.node.set("parallelMultiple", flag.to_string())
  }
  if total < 2 {
    event.node.unset("parallelMultiple")
  }
  if !writes {
    return
  }
  let node = if ref_id != "" {
    let root = required(doc, ref_id)
    guard definition_type == "" &&
      value == "" &&
      timer_kind == "" &&
      is_a(doc, root, "EventDefinition") &&
      doc.parent(root).map(p => kind(p, "Definitions")).unwrap_or(false) else {
      raise invalid("Expected a root event definition ID alone")
    }
    guard root.kind.strip_prefix("bpmn:") is Some(local_name) else {
      raise invalid("Unsupported definition type")
    }
    ignore(event_tag(doc, event, local_name.to_owned()))
    let ref_node = model_node("eventDefinitionRef")
    ref_node.set_text(ref_id)
    ref_node
  } else {
    if timer_kind != "" &&
      (
        definition_type != "TimerEventDefinition" ||
        !["timeDuration", "timeCycle", "timeDate"].contains(timer_kind)
      ) {
      raise invalid("Select a timer with timeDuration, timeCycle or timeDate")
    }
    let node = model_node(event_tag(doc, event, definition_type))
    write_trigger(
      doc,
      event,
      node,
      definition_type,
      value,
      if timer_kind == "" {
        "timeDuration"
      } else {
        timer_kind
      },
    )
    node
  }
  let refs = event.node.content
    .search_by(item => {
      match item {
        @tree.Child(c) => is_ref(c)
        _ => false
      }
    })
    .unwrap_or(event.node.content.length())
  if is_ref(node) && position < refs {
    position = refs
  }
  if !is_ref(node) && position > refs {
    position = refs
  }
  event.node.content.insert(position, @tree.Child(node))
}
