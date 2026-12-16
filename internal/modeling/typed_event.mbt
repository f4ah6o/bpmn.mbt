///|
/// Set a single inline event trigger. Never replace authored extension data
/// or silently discard multiple definitions and external references.
pub fn set_event_definition(
  doc : Document,
  event : @model.Entry,
  definition_type : String,
  value : String,
) -> Unit raise Failure {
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
      let node = model_node(schema.tag)
      event.node.append(node)
      node
    }
  }
  let blank = value.trim().is_empty()
  match definition_type {
    "TimerEventDefinition" | "ConditionalEventDefinition" => {
      let tag = if definition_type == "TimerEventDefinition" {
        "timeDuration"
      } else {
        "condition"
      }
      if blank ||
        own_child(node, @model.bpmn, "timeDate") is Some(_) ||
        own_child(node, @model.bpmn, "timeCycle") is Some(_) {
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
