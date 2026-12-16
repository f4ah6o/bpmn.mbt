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
  incompatible_structure(a, b)
}

///|
/// Compare the underlying item type separately from its collection flag.
fn incompatible_structure(a : Entry, b : Entry) -> Bool {
  if attr(a, "itemKind") != "" &&
    attr(b, "itemKind") != "" &&
    attr(a, "itemKind") != attr(b, "itemKind") {
    return true
  }
  let xsd = "http://www.w3.org/2001/XMLSchema"
  guard attr(a, "structureRef").split_once(":") is Some((p, x)) &&
    attr(b, "structureRef").split_once(":") is Some((q, y)) &&
    a.scope.get(p.to_owned()) == Some(xsd) &&
    b.scope.get(q.to_owned()) == Some(xsd) else {
    return false
  }
  if ["true", "1"].contains(attr(a, "isCollection")) &&
    !["true", "1"].contains(attr(b, "isCollection")) {
    // §10.3.8 compares the scalar item with its collection. Built-in
    // XML Schema list types have distinct names for their member types.
    match x.to_owned() {
      "IDREFS" => return y != "IDREF"
      "ENTITIES" => return y != "ENTITY"
      "NMTOKENS" => return y != "NMTOKEN"
      _ => ()
    }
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
      if has_child(task, "ioSpecification") {
        let issue = if in_executable_process(doc, task) { report } else { warn }
        issue(
          "call-io", task, "The call declares I/O but the called element has no matching specification",
        )
      }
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
        if (name == "InputSet" || name == "OutputSet") &&
          call_set_signature(doc, element) is Some(current) &&
          call_set_signature(doc, required[i]) is Some(expected) &&
          current != expected {
          report(
            "call-set", task, "The input and output sets must refer to the same corresponding ports as the called element",
          )
          return
        }
        if (attr(element, "itemSubjectRef") == "") !=
          (attr(required[i], "itemSubjectRef") == "") ||
          is_true(doc, element, "isCollection") !=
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
      endpoint(doc, msg, "itemRef") is Some(b) &&
      (
        attr(item, "itemSubjectRef") == "" ||
        (
          endpoint(doc, item, "itemSubjectRef") is Some(a) &&
          incompatible_items(doc, a, b)
        )
      ) {
      issue(
        "task-message-type", task, "The task data item must have the message item type",
      )
    }
  }
}

///|
/// §10.8. Each nested lane set defines its own partition. Only compare
/// declared types. A missing or unresolved type provides no such evidence.
fn check_lane_partitions(
  doc : Document,
  lanes : Entry,
  report : Report,
) -> Unit {
  let mut common : String? = None
  for lane in children_of(doc, lanes, "Lane") {
    let embedded = doc
      .children(lane)
      .iter()
      .find_first(child => {
        child.node.uri == @model.bpmn &&
        child.node.name_part == "partitionElement"
      })
    let partition = match endpoint(doc, lane, "partitionElementRef") {
      Some(target) => Some(target)
      None => embedded
    }
    guard partition is Some(item) && !kind(item, "BaseElement") else {
      continue
    }
    if common is Some(expected) && expected != item.kind {
      report(
        "lane-partition-type", lane, "Partition elements in a lane set must have the same type",
      )
    } else {
      common = Some(item.kind)
    }
  }
}

///|
/// §10.3.6. Compare set membership by the position and kind of each
/// referenced port, since local identifiers differ across call boundaries.
fn call_set_signature(doc : Document, io_set : Entry) -> Array[String]? {
  guard doc.parent(io_set) is Some(io) else { return None }
  let result = []
  for r in doc.references_from(io_set) {
    guard r.descriptor.uri == @model.bpmn else { continue }
    guard r.target is Some(port) && port.parent == Some(io.index) else {
      return None
    }
    let mut position = 0
    for sibling in doc.children(io) {
      if sibling.index == port.index {
        break
      }
      if sibling.kind == port.kind {
        position += 1
      }
    }
    result.push("\{r.property}:\{port.kind}:\{position}")
  }
  result.sort()
  Some(result)
}

///|
/// The Error and Escalation tables in §8 distinguish a throw from an unqualified catch.
/// A referenced declaration may be shared by executable and descriptive
/// processes, so assess this requirement at each use.
fn check_throw_code(
  doc : Document,
  event : Entry,
  def : Entry,
  report : Report,
) -> Unit {
  let (key, field) = match def.kind {
    "bpmn:ErrorEventDefinition" => ("errorRef", "errorCode")
    "bpmn:EscalationEventDefinition" => ("escalationRef", "escalationCode")
    _ => return
  }
  guard is_a(doc, event, "ThrowEvent") && in_executable_process(doc, event) else {
    return
  }
  if attr(def, key) == "" ||
    (
      endpoint(doc, def, key) is Some(decl) &&
      attr(decl, field).trim().is_empty()
    ) {
    report(
      "throw-code",
      event,
      "An executable throw requires a declaration with " + field,
    )
  }
}

///|
/// §10.4.1. Empty input and output sets are legal. A declared port,
/// however, must participate in at least one set of the matching direction.
fn check_port_membership(doc : Document, io : Entry, report : Report) -> Unit {
  if !has_child(io, "inputSet") || !has_child(io, "outputSet") {
    report(
      "io-required", io, "An I/O specification requires at least one input set and one output set",
    )
  }
  if doc.parent(io) is Some(parent) &&
    is_a(doc, parent, "SubProcess") &&
    (has_child(io, "dataInput") || has_child(io, "dataOutput")) {
    report(
      "embedded-io", parent, "Embedded subprocesses share enclosing data and cannot declare their own I/O ports",
    )
  }
  let members : Set[Int32] = Set([])
  for item in doc.children(io) {
    guard kind(item, "InputSet") || kind(item, "OutputSet") else { continue }
    let input = kind(item, "InputSet")
    let property = if input { "dataInputRefs" } else { "dataOutputRefs" }
    for r in doc.references_from(item) {
      if r.descriptor.uri == @model.bpmn &&
        r.property == property &&
        r.target is Some(port) &&
        port.parent == Some(io.index) &&
        kind(port, if input { "DataInput" } else { "DataOutput" }) {
        members.insert(port.index)
      }
    }
  }
  for port in doc.children(io) {
    if (kind(port, "DataInput") || kind(port, "DataOutput")) &&
      !members.contains(port.index) {
      report(
        "io-unused-port", port, "Each declared input or output must belong to a corresponding set",
      )
    }
  }
}

///|
/// §10.4.1 Events. The order of the definitions determines the order
/// of the ports, including positions occupied by untyped triggers.
fn check_event_data(
  doc : Document,
  event : Entry,
  defs : Array[Entry],
  report : Report,
) -> Unit {
  let ports = children_of(
    doc,
    event,
    if is_a(doc, event, "ThrowEvent") {
      "DataInput"
    } else {
      "DataOutput"
    },
  )
  for i, def in defs {
    let key = match def.kind {
      "bpmn:MessageEventDefinition" => "messageRef"
      "bpmn:ErrorEventDefinition" => "errorRef"
      "bpmn:EscalationEventDefinition" => "escalationRef"
      "bpmn:SignalEventDefinition" => "signalRef"
      _ => continue
    }
    guard endpoint(doc, def, key) is Some(payload) &&
      endpoint(
        doc,
        payload,
        if kind(payload, "Message") {
          "itemRef"
        } else {
          "structureRef"
        },
      )
      is Some(expected) else {
      continue
    }
    if defs.length() > 1 && ports.length() != defs.length() {
      report(
        "event-port-count", event, "A multiple event with typed payloads needs one data port per trigger",
      )
      return
    }
    if ports.get(i) is Some(port) &&
      (
        attr(port, "itemSubjectRef") == "" ||
        (
          endpoint(doc, port, "itemSubjectRef") is Some(actual) &&
          incompatible_items(doc, actual, expected)
        )
      ) {
      report(
        "event-port-type", port, "The data port must match the payload type of the corresponding trigger",
      )
    }
  }
}

///|
/// §10.3.1. Resource bindings belong to the referenced resource. Expressions
/// may compute assignments dynamically; only their presence is checkable here.
fn check_resource_assignment(
  doc : Document,
  role : Entry,
  report : Report,
  warn : Report,
) -> Unit {
  let link = @graph.reference_child(doc, role, "resourceRef")
  for assignment in children_of(doc, role, "ResourceAssignmentExpression") {
    if link is Some(_) {
      warn(
        "resource-choice", role, "Use a resource reference or an assignment expression, not both",
      )
    }
    if children_of(doc, assignment, "Expression").is_empty() {
      report(
        "resource-expression", assignment, "A resource assignment requires an expression",
      )
    }
  }
  for binding in children_of(doc, role, "ResourceParameterBinding") {
    if link is None {
      report(
        "resource-binding", binding, "A parameter binding needs a resource reference",
      )
    } else if link is Some(child) &&
      @graph.resolve_child_ref(doc, child) is Some(resource) &&
      endpoint(doc, binding, "parameterRef") is Some(parameter) &&
      parameter.parent != Some(resource.index) {
      report(
        "resource-binding", binding, "The bound parameter must belong to the selected resource",
      )
    }
  }
}

///|
/// §10.3.6, Table 10.25. A binding relates this callable element's sets
/// to an operation on an interface it supports. Leave unresolved imports
/// to the reference checker.
fn check_binding_scope(
  doc : Document,
  binding : Entry,
  report : Report,
) -> Unit {
  guard doc.parent(binding) is Some(owner) else { return }
  for property in ["inputDataRef", "outputDataRef"] {
    if endpoint(doc, binding, property) is Some(port) &&
      doc.parent(port).bind(io => io.parent) != Some(owner.index) {
      report(
        "binding-io", binding, "The I/O binding must reference sets declared by this callable element",
      )
    }
  }
  if endpoint(doc, binding, "operationRef") is Some(op) &&
    !doc
    .references_from(owner)
    .any(r => {
      r.descriptor.uri == @model.bpmn &&
      r.property == "supportedInterfaceRef" &&
      (r.target is None || r.target.map(it => it.index) == op.parent)
    }) {
    report(
      "binding-interface", binding, "The bound operation must belong to a supported interface",
    )
  }
}

///|
/// §10.3.3. A media type consists of tokens with a single slash before
/// any parameters. A language name alone does not identify a media type.
fn script_media_type(value : String) -> Bool {
  let chars = value.trim().to_owned().to_array()
  let mut i = 0
  for n in 0..<2 {
    if n == 1 {
      guard chars.get(i) == Some('/') else { return false }
      i += 1
    }
    let start = i
    while i < chars.length() &&
          (
            media_alnum(chars[i]) ||
            ['!', '#', '$', '&', '^', '_', '.', '+', '-'].contains(chars[i])
          ) {
      i += 1
    }
    if i == start || i - start > 127 || !media_alnum(chars[start]) {
      return false
    }
  }
  while i < chars.length() {
    while i < chars.length() && (chars[i] == ' ' || chars[i] == '\t') {
      i += 1
    }
    guard chars.get(i) == Some(';') else { return false }
    i += 1
    while i < chars.length() && (chars[i] == ' ' || chars[i] == '\t') {
      i += 1
    }
    let start = i
    while i < chars.length() && media_token(chars[i]) {
      i += 1
    }
    guard i > start && chars.get(i) == Some('=') else { return false }
    i += 1
    if chars.get(i) == Some('"') {
      i += 1
      while i < chars.length() && chars[i] != '"' {
        if chars[i] == '\\' {
          i += 1
        }
        if i == chars.length() || chars[i] == '\n' || chars[i] == '\r' {
          return false
        }
        i += 1
      }
      guard chars.get(i) == Some('"') else { return false }
      i += 1
    } else {
      let token_start = i
      while i < chars.length() && media_token(chars[i]) {
        i += 1
      }
      if i == token_start {
        return false
      }
    }
  }
  true
}

///|
fn media_alnum(c : Char) -> Bool {
  (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')
}

///|
fn media_token(c : Char) -> Bool {
  c.to_int() > 32 &&
  c.to_int() < 127 &&
  !['(', ')', '<', '>', '@', ',', ';', ':', '\\', '"', '/', '[', ']', '?', '='].contains(
    c,
  )
}

///|
/// §10.3.3 / §10.3.7. The model vocabulary provides two reserved
/// implementation values; other technologies are identified by URI.
fn check_process_declaration(
  doc : Document,
  e : Entry,
  report : Report,
  warn : Report,
) -> Unit {
  if (is_a(doc, e, "Task") || is_a(doc, e, "GlobalTask")) &&
    e.node.get("implementation") is Some(technology) &&
    !["##unspecified", "##WebService"].contains(technology) &&
    !language_uri(technology) {
    let issue = if ["webService", "WebService", "##webService"].contains(
        technology,
      ) {
      warn
    } else {
      report
    }
    issue(
      "task-implementation", e, "Specify ##WebService, ##unspecified or a technology URI",
    )
  }
  // §10.3.6. External behavior can be documented without exposing
  // the callable element as an actual service. Flag the missing binding
  // for review instead of assuming deployment intent.
  if is_a(doc, e, "CallableElement") &&
    has_child(e, "supportedInterfaceRef") &&
    !has_child(e, "ioBinding") {
    warn(
      "callable-binding", e, "A callable element exposed as a service needs an I/O binding",
    )
  }
  // §10.4.1. The type is owned by the object. Each visual reference
  // may carry its own state, including in different enclosing scopes.
  if kind(e, "DataObject") && has_child(e, "dataState") {
    report(
      "data-object-state", e, "Declare the data state on a data object reference",
    )
  } else if kind(e, "DataObjectReference") &&
    e.node.get("itemSubjectRef") is Some(_) {
    report(
      "object-reference-type", e, "Declare the item definition on the referenced data object",
    )
  } else if kind(e, "DataStore") &&
    is_true(doc, e, "isUnlimited") &&
    e.node.get("capacity") is Some(_) {
    warn("store-capacity", e, "An unlimited data store ignores its capacity")
  }
}
