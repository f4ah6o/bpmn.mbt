///|
/// A referenced declaration in a not-yet-loaded namespace cannot be treated
/// as a None trigger, a missing message or an invalid local reference.
fn has_unknown_definition(doc : Document, event : Entry) -> Bool {
  doc
  .references_from(event)
  .any(r => {
    r.descriptor.uri == @model.bpmn &&
    r.property == "eventDefinitionRef" &&
    r.target is None
  })
}

///|
fn check_process_references(
  doc : Document,
  refs : Array[@model.Reference],
  report : Report,
  warn : Report,
) -> Unit {
  let sent : Map[(Int32, Int32), Int32] = Map([])
  for r in refs {
    let event = r.owner
    if kind(event, "MessageFlow") &&
      r.property == "sourceRef" &&
      r.target is Some(source) &&
      kind(source, "EndEvent") &&
      event.parent is Some(collab) {
      let key = (collab, source.index)
      let count = sent.get(key).unwrap_or(0) + 1
      sent[key] = count
      if count == 2 &&
        event_defs(doc, source).length() == 1 &&
        !has_unknown_definition(doc, source) {
        report(
          "end-message-multiple", source, "An end event sending multiple message flows must have multiple results",
        )
      }
    }
    let trigger = r.property == "eventDefinitionRef"
    if r.target is Some(target) {
      if trigger && !is_a(doc, target, "EventDefinition") {
        report(
          "event-definition-ref", event, "A referenced trigger must be an event definition",
        )
      }
      continue
    }
    guard trigger ||
      is_a(doc, event, "EventDefinition") ||
      kind(event, "MultiInstanceLoopCharacteristics") else {
      continue
    }
    if r.text.split_once(":") is Some((prefix, _)) &&
      r.location.scope.get(prefix.to_owned()) is Some(uri) &&
      Some(uri) != doc.tree.root.get("targetNamespace") {
      warn(
        if trigger {
          "event-definition-external"
        } else {
          "process-reference-external"
        },
        event,
        "The external target for " + r.property + " is unavailable",
      )
    } else {
      report(
        if trigger {
          "event-definition-ref"
        } else {
          "process-reference"
        },
        event,
        "Cannot resolve " + r.property + " in this model",
      )
    }
  }
}

///|
fn task_io(doc : Document, task : Entry, name : String) -> Array[Entry] {
  match children_of(doc, task, "InputOutputSpecification").get(0) {
    Some(io) => children_of(doc, io, name)
    None => []
  }
}

///|
/// §10.3.3. Item equivalence is knowable for identical item definitions,
/// or for different collection cardinalities and distinct built-in types.
/// Unloaded structure definitions may denote aliases.
fn incompatible_items(doc : Document, a : Entry, b : Entry) -> Bool {
  if a.index == b.index {
    return false
  }
  if is_true(doc, a, "isCollection") != is_true(doc, b, "isCollection") {
    return true
  }
  let xsd = "http://www.w3.org/2001/XMLSchema"
  guard attr(a, "structureRef").split_once(":") is Some((p, x)) &&
    attr(b, "structureRef").split_once(":") is Some((q, y)) &&
    a.scope.get(p.to_owned()) == Some(xsd) &&
    b.scope.get(q.to_owned()) == Some(xsd) else {
    return false
  }
  x != y
}

///|
fn check_task_contract(
  doc : Document,
  task : Entry,
  report : Report,
  warn : Report,
) -> Unit {
  if kind(task, "CallActivity") &&
    endpoint(doc, task, "calledElement") is Some(called) {
    if !is_a(doc, called, "CallableElement") {
      report(
        "call-target", task, "A call activity must reference a callable element",
      )
      return
    }
    if !has_child(called, "ioSpecification") {
      return
    }
    for name in ["DataInput", "DataOutput", "InputSet", "OutputSet"] {
      let actual = task_io(doc, task, name)
      let required = task_io(doc, called, name)
      if actual.length() != required.length() {
        report(
          "call-io", task, "The input/output specification must match the called element",
        )
        return
      }
      for i, element in actual {
        if is_true(doc, element, "isCollection") !=
          is_true(doc, required[i], "isCollection") ||
          (
            endpoint(doc, element, "itemSubjectRef") is Some(a) &&
            endpoint(doc, required[i], "itemSubjectRef") is Some(b) &&
            incompatible_items(doc, a, b)
          ) {
          // Non-executable diagrams may still be refining their data types.
          let issue = if in_executable_process(doc, task) {
            report
          } else {
            warn
          }
          issue("call-io", task, "The data item must match the called element")
          return
        }
      }
    }
    return
  }
  if !kind(task, "ServiceTask") &&
    !kind(task, "SendTask") &&
    !kind(task, "ReceiveTask") {
    return
  }
  let service = kind(task, "ServiceTask")
  let operation = endpoint(doc, task, "operationRef")
  if service && operation is None {
    return
  }
  if !service && attr(task, "messageRef") == "" {
    return
  }
  // Platform-specific service bindings can expand one message into several
  // implementation parameters; retain a portability warning for these.
  let issue = if service &&
    !["", "##WebService", "##webService", "##unspecified"].contains(
      attr(task, "implementation"),
    ) {
    warn
  } else {
    report
  }
  for input in [true, false] {
    if !service && input != kind(task, "SendTask") {
      continue
    }
    let message = if operation is Some(op) && service {
      let key = if input { "inMessageRef" } else { "outMessageRef" }
      if !input && !has_child(op, key) {
        continue
      }
      @graph.reference_child(doc, op, key).bind(child => {
        @graph.resolve_child_ref(doc, child)
      })
    } else {
      endpoint(doc, task, "messageRef")
    }
    let items = task_io(
      doc,
      task,
      if input {
        "DataInput"
      } else {
        "DataOutput"
      },
    )
    let sets = task_io(doc, task, if input { "InputSet" } else { "OutputSet" })
    if items.length() > 1 ||
      sets.length() > 1 ||
      (service && (items.is_empty() || (input && sets.is_empty()))) {
      issue(
        "task-message-io",
        task,
        if input {
          "The task input count does not match the operation or message"
        } else {
          "The task output count does not match the operation or message"
        },
      )
    } else if items.get(0) is Some(item) &&
      message is Some(msg) &&
      endpoint(doc, item, "itemSubjectRef") is Some(a) &&
      endpoint(doc, msg, "itemRef") is Some(b) &&
      incompatible_items(doc, a, b) {
      issue(
        "task-message-type", task, "The task data item must have the message item type",
      )
    }
  }
}
