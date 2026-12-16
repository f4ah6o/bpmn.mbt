///|
/// BPMN 2.0.2 §10.5, table 10.98. Names pair links within one flow
/// container; a reusable definition can occur in several containers.
fn check_scope_links(doc : Document, scope : Entry, report : Report) -> Unit {
  let groups : Map[String, Array[(Entry, Entry)]] = Map([])
  for event in children_of(doc, scope, "Event") {
    for def in event_defs(doc, event) {
      guard kind(def, "LinkEventDefinition") else { continue }
      let name = attr(def, "name")
      if name.trim().is_empty() {
        report("link-name", event, "A link requires a non-empty name")
        continue
      }
      groups.get_or_init(name, fn() { [] }).push((event, def))
    }
  }
  for _, group in groups {
    let catches = group.filter(pair => kind(pair.0, "IntermediateCatchEvent"))
    let throws = group.filter(pair => kind(pair.0, "IntermediateThrowEvent"))
    if catches.length() != 1 || throws.is_empty() {
      for pair in group {
        report(
          "link-pair",
          pair.0,
          "A link needs one catch and at least one throw of the same name in this scope",
        )
      }
      continue
    }
    for pair in group {
      let (event, def) = pair
      let catch_link = kind(event, "IntermediateCatchEvent")
      let peers = if catch_link { throws } else { catches }
      for r in doc.references_from(def) {
        guard r.descriptor.uri == @model.bpmn &&
          (r.property == "target" || r.property == "source") else {
          continue
        }
        if (r.property == "source") != catch_link ||
          (
            r.target is Some(target) &&
            !peers.any(p => p.1.index == target.index)
          ) {
          report(
            "link-reference", event, "A link reference must identify the opposite definition of the same pair",
          )
        }
      }
    }
  }
}

///|
fn check_process_scope(doc : Document, scope : Entry, report : Report) -> Unit {
  let members = doc.children(scope)
  if kind(scope, "AdHocSubProcess") {
    if !members.any(e => is_a(doc, e, "Activity")) {
      report(
        "adhoc-activity", scope, "An ad-hoc subprocess must contain an activity",
      )
    }
    for e in members {
      if kind(e, "StartEvent") ||
        kind(e, "EndEvent") ||
        is_a(doc, e, "ChoreographyActivity") ||
        is_a(doc, e, "ConversationNode") ||
        kind(e, "ConversationLink") {
        report(
          "adhoc-member", e, "This element is not permitted in an ad-hoc subprocess",
        )
      }
    }
  } else {
    let start = members.any(e => kind(e, "StartEvent"))
    let end = members.any(e => kind(e, "EndEvent"))
    // An instantiating gateway or receive task is itself an entry point.
    if start && !end {
      report(
        "process-end", scope, "A scope with a start event needs an end event",
      )
    } else if end &&
      !start &&
      !members.any(e => {
        (kind(e, "ReceiveTask") || kind(e, "EventBasedGateway")) &&
        is_true(doc, e, "instantiate")
      }) {
      report(
        "process-start", scope, "A scope with an end event needs a start event",
      )
    }
  }
  check_scope_links(doc, scope, report)
}

///|
fn in_executable_process(doc : Document, e : Entry) -> Bool {
  ancestor_of_type(doc, e, "Process") is Some(index) &&
  is_true(doc, doc.entries[index], "isExecutable")
}

///|
fn check_loop(
  doc : Document,
  e : Entry,
  report : Report,
  warn : Report,
) -> Unit {
  if kind(e, "StandardLoopCharacteristics") {
    if in_executable_process(doc, e) &&
      !has_child(e, "loopCondition") &&
      attr(e, "loopMaximum") == "" {
      report(
        "standard-loop-criteria", e, "An executable loop requires repetition criteria",
      )
    }
    return
  }
  guard doc.parent(e) is Some(activity) else { return }
  for cardinality in doc.children(e) {
    if cardinality.node.uri == @model.bpmn &&
      cardinality.node.name_part == "loopCardinality" &&
      uses_xpath(doc, cardinality) &&
      fractional_literal(cardinality.node.text()) {
      report(
        "multi-instance-integer", e, "The number of loop instances must be an integer",
      )
    }
  }
  for ref_item in doc.references_from(e) {
    guard ref_item.descriptor.uri == @model.bpmn &&
      ref_item.target is Some(target) else {
      continue
    }
    if ref_item.property == "oneBehaviorEventRef" ||
      ref_item.property == "noneBehaviorEventRef" {
      if !is_a(doc, target, "EventDefinition") {
        report(
          "multi-instance-event", e, "The multi-instance behavior must refer to an event definition",
        )
      }
      continue
    }
    let input = ref_item.property == "loopDataInputRef"
    guard input || ref_item.property == "loopDataOutputRef" else { continue }
    if is_a(doc, activity, "Task") {
      let name = if input { "DataInput" } else { "DataOutput" }
      if !task_io(doc, activity, name).any(item => item.index == target.index) {
        report(
          "multi-instance-io", e, "A task loop must reference the corresponding input or output in its own I/O specification",
        )
        continue
      }
    } else if is_a(doc, activity, "SubProcess") {
      if !(kind(target, "DataObject") || kind(target, "DataObjectReference")) ||
        !data_visible(doc, activity, target) {
        report(
          "multi-instance-io", e, "A subprocess loop must reference a visible data object",
        )
        continue
      }
    }
    let data = if kind(target, "DataObjectReference") {
      guard endpoint(doc, target, "dataObjectRef") is Some(item) else {
        continue
      }
      item
    } else {
      target
    }
    if endpoint(doc, data, "itemSubjectRef") is Some(collection) {
      let property = if input { "inputDataItem" } else { "outputDataItem" }
      for item in doc.children(e) {
        if item.node.uri == @model.bpmn &&
          item.node.name_part == property &&
          endpoint(doc, item, "itemSubjectRef") is Some(scalar) &&
          incompatible_structure(collection, scalar) {
          report(
            "multi-instance-item-type", item, "The iteration item must have the scalar type of the loop collection",
          )
        }
      }
    }
    if !is_true(doc, data, "isCollection") &&
      !endpoint(doc, data, "itemSubjectRef")
      .map(item => is_true(doc, item, "isCollection"))
      .unwrap_or(false) {
      report(
        "multi-instance-collection", e, "Loop data must be collection-valued",
      )
    }
  }
  for item in doc.children(e) {
    if (
        item.node.name_part == "inputDataItem" ||
        item.node.name_part == "outputDataItem"
      ) &&
      item.node.uri == @model.bpmn &&
      (
        is_true(doc, item, "isCollection") ||
        endpoint(doc, item, "itemSubjectRef")
        .map(t => is_true(doc, t, "isCollection"))
        .unwrap_or(false)
      ) {
      report(
        "multi-instance-item", e, "An individual loop item must have scalar type",
      )
    }
    if kind(item, "ComplexBehaviorDefinition") &&
      (!has_child(item, "condition") || !has_child(item, "event")) {
      report(
        "multi-instance-definition", e, "A complex behavior definition requires a condition and an implicit throw event",
      )
    }
  }
  if !has_child(e, "loopCardinality") && !has_child(e, "loopDataInputRef") {
    // An extension may supply a platform-specific collection. Its semantics
    // are not known to the portable BPMN validator.
    let issue = if in_executable_process(doc, e) &&
      !has_child(e, "extensionElements") {
      report
    } else {
      warn
    }
    issue(
      "multi-instance-input", e, "No standard loop cardinality or collection is specified for this multi-instance activity",
    )
  }
  if attr(e, "behavior") == "Complex" &&
    !has_child(e, "complexBehaviorDefinition") {
    report(
      "multi-instance-complex", e, "Complex behavior requires a complex behavior definition",
    )
  }
}

///|
fn check_activity_rules(
  doc : Document,
  e : Entry,
  graph : Connections,
  report : Report,
) -> Unit {
  if kind(e, "ReceiveTask") &&
    is_true(doc, e, "instantiate") &&
    graph.incoming.contains(e.index) {
    report(
      "receive-task-instantiate", e, "An instantiating receive task cannot have incoming sequence flows",
    )
  }
  for key in ["startQuantity", "completionQuantity"] {
    if doc.attribute(e, key) is Some(Number(value, ..)) && value < 1.0 {
      report("activity-quantity", e, key + " must be at least one")
    }
  }
  if kind(e, "ScriptTask") &&
    (has_child(e, "script") || e.node.get("scriptFormat") is Some(_)) &&
    !script_media_type(attr(e, "scriptFormat")) {
    report("script-format", e, "A script needs a valid scriptFormat media type")
  }
}

///|
/// §10.5.6. Match handlers by resolved declaration, not by display name or
/// merely by event type. Inline and boundary handlers have different scopes.
fn check_handler(
  doc : Document,
  event : Entry,
  defs : Array[Entry],
  handlers : Map[String, Bool],
  report : Report,
) -> Unit {
  let boundary = kind(event, "BoundaryEvent")
  let owner = if boundary {
    endpoint(doc, event, "attachedToRef").map(e => e.index)
  } else if kind(event, "StartEvent") &&
    doc.parent(event) is Some(sub) &&
    is_true(doc, sub, "triggeredByEvent") {
    sub.parent
  } else {
    None
  }
  guard owner is Some(index) else { return }
  let declarations : Array[String] = []
  for def in defs {
    let key = match def.kind {
      "bpmn:MessageEventDefinition" => "messageRef"
      "bpmn:SignalEventDefinition" => "signalRef"
      "bpmn:ErrorEventDefinition" => "errorRef"
      "bpmn:EscalationEventDefinition" => "escalationRef"
      _ => ""
    }
    let declaration = if key != "" && attr(def, key) != "" {
      guard endpoint(doc, def, key) is Some(target) else { return }
      if kind(target, "Error") || kind(target, "Escalation") {
        let code = attr(
          target,
          if kind(target, "Error") {
            "errorCode"
          } else {
            "escalationCode"
          },
        )
        if code == "" {
          "*"
        } else {
          Json::string(code).stringify()
        }
      } else {
        target.index.to_string()
      }
    } else if kind(def, "CancelEventDefinition") ||
      kind(def, "CompensateEventDefinition") ||
      kind(def, "ErrorEventDefinition") ||
      kind(def, "EscalationEventDefinition") {
      "*"
    } else {
      def.index.to_string()
    }
    declarations.push("\{def.kind}:\{declaration}")
  }
  // Multiple catches have no intrinsic order. Keep conjunction (parallel
  // multiple) distinct from disjunction (multiple).
  declarations.sort()
  let parallel = is_true(doc, event, "parallelMultiple")
  let group = "\{boundary}:\{index}:\{parallel}:" + declarations.join(",")
  let interrupting = !["false", "0"].contains(
    attr(event, if boundary { "cancelActivity" } else { "isInterrupting" }),
  )
  if handlers.get(group) is Some(previous) && (interrupting || previous) {
    report(
      "event-handler-conflict", event, "An interrupting handler must be unique for its event declaration in this scope",
    )
  }
  handlers[group] = interrupting || handlers.get(group).unwrap_or(false)
}

///|
fn compensation_scope(doc : Document, e : Entry) -> Bool {
  is_a(doc, e, "SubProcess") &&
  is_true(doc, e, "triggeredByEvent") &&
  children_of(doc, e, "StartEvent").any(s => {
    event_defs(doc, s).any(d => kind(d, "CompensateEventDefinition"))
  })
}

///|
/// §10.7. An annotation attached to a boundary does not count as a handler.
fn check_compensation(
  doc : Document,
  event : Entry,
  def : Entry,
  associations : Map[Int32, Array[Entry]],
  compensable : Map[Int32, Bool],
  report : Report,
) -> Unit {
  if kind(event, "BoundaryEvent") {
    let edges = associations
      .get(event.index)
      .unwrap_or([])
      .filter(a => {
        !endpoint(doc, a, "targetRef")
        .map(t => kind(t, "TextAnnotation"))
        .unwrap_or(false)
      })
    guard edges.length() == 1 else {
      report(
        "compensation-association", event, "A compensation boundary needs one association to a compensation activity",
      )
      return
    }
    let edge = edges[0]
    if edge.parent != event.parent {
      report(
        "compensation-association-scope", edge, "A compensation association must belong to the handler scope",
      )
    }
    if attr(edge, "associationDirection") != "One" {
      report(
        "compensation-direction", edge, "The association must point from the boundary to the compensation activity",
      )
    }
    if endpoint(doc, edge, "targetRef") is Some(target) &&
      (
        !is_a(doc, target, "Activity") ||
        !is_true(doc, target, "isForCompensation") ||
        target.parent != event.parent ||
        endpoint(doc, event, "attachedToRef").map(a => a.index) ==
        Some(target.index)
      ) {
      report(
        "compensation-target", edge, "The handler must be a separate compensation activity in the same scope",
      )
    }
  } else if is_a(doc, event, "ThrowEvent") &&
    endpoint(doc, def, "activityRef") is Some(target) {
    let visible = target.parent == event.parent ||
      (
        doc.parent(event) is Some(sub) &&
        compensation_scope(doc, sub) &&
        target.parent == sub.parent
      )
    if !visible || !is_a(doc, target, "Activity") {
      report(
        "compensation-scope", event, "The referenced activity must be visible from this compensation throw",
      )
    } else if !compensable.contains(target.index) &&
      !children_of(doc, target, "SubProcess").any(sub => {
        compensation_scope(doc, sub)
      }) {
      report(
        "compensation-handler", event, "A targeted activity requires a compensation boundary or compensation event subprocess",
      )
    }
  }
}

///|
fn check_advanced(
  doc : Document,
  active : Map[Int32, Bool],
  refs : Array[@model.Reference],
  graph : Connections,
  report : Report,
  warn : Report,
) -> Unit {
  check_process_references(doc, refs, report, warn)
  let associations : Map[Int32, Array[Entry]] = Map([])
  let compensable : Map[Int32, Bool] = Map([])
  let handlers_for_compensation : Set[Int32] = Set([])
  let handlers : Map[String, Bool] = Map([])
  for e in doc.entries {
    guard active.contains(e.index) else { continue }
    if kind(e, "Association") && endpoint(doc, e, "sourceRef") is Some(source) {
      associations.get_or_init(source.index, fn() { [] }).push(e)
      if kind(source, "BoundaryEvent") &&
        endpoint(doc, e, "targetRef") is Some(target) &&
        (
          has_unknown_definition(doc, source) ||
          event_defs(doc, source).any(d => kind(d, "CompensateEventDefinition"))
        ) {
        handlers_for_compensation.insert(target.index)
      }
    } else if kind(e, "BoundaryEvent") &&
      endpoint(doc, e, "attachedToRef") is Some(host) &&
      event_defs(doc, e).any(d => kind(d, "CompensateEventDefinition")) {
      compensable[host.index] = true
    }
  }
  for e in doc.entries {
    guard active.contains(e.index) else { continue }
    check_process_declaration(doc, e, report, warn)
    if is_a(doc, e, "Expression") {
      check_xpath(doc, e, report)
    }
    if kind(e, "Process") &&
      attr(e, "processType") == "Public" &&
      is_true(doc, e, "isExecutable") {
      report("public-executable", e, "A public process cannot be executable")
    }
    if is_a(doc, e, "ResourceRole") {
      check_resource_assignment(doc, e, report, warn)
    }
    if kind(e, "InputOutputSpecification") {
      check_port_membership(doc, e, report)
    } else if kind(e, "InputOutputBinding") {
      check_binding_scope(doc, e, report)
    } else if (kind(e, "DataInput") || kind(e, "DataOutput")) &&
      endpoint(doc, e, "itemSubjectRef") is Some(item) &&
      is_true(doc, e, "isCollection") != is_true(doc, item, "isCollection") {
      let issue = if in_executable_process(doc, e) { report } else { warn }
      issue(
        "port-collection", e, "A data input or output must agree with its item definition on isCollection",
      )
    }
    if kind(e, "LaneSet") {
      check_lane_partitions(doc, e, report)
      check_lane_members(doc, e, report, warn)
    }
    if kind(e, "Process") || is_a(doc, e, "SubProcess") {
      check_process_scope(doc, e, report)
    }
    if kind(e, "ComplexGateway") || kind(e, "ConditionalEventDefinition") {
      for expr in doc.children(e) {
        if expr.node.uri == @model.bpmn &&
          ["condition", "activationCondition"].contains(expr.node.name_part) &&
          kind(expr, "FormalExpression") &&
          endpoint(doc, expr, "evaluatesToTypeRef") is Some(item) &&
          kind(item, "ItemDefinition") &&
          (
            is_true(doc, item, "isCollection") ||
            xsd_atom(doc, item).map(t => t != "boolean").unwrap_or(false)
          ) {
          report(
            "activation-boolean", expr, "An activation condition must evaluate to a scalar Boolean",
          )
        }
      }
    }
    if attr(e, "default") != "" &&
      endpoint(doc, e, "default") is Some(edge) &&
      kind(edge, "SequenceFlow") &&
      @graph.has_condition(edge) &&
      endpoint(doc, edge, "sourceRef").map(t => t.index) == Some(e.index) {
      warn(
        "default-condition", edge, "A condition on a default sequence flow is ignored",
      )
    }
    if is_a(doc, e, "Activity") {
      if is_true(doc, e, "isForCompensation") &&
        !handlers_for_compensation.contains(e.index) &&
        !compensation_scope(doc, e) {
        report(
          "compensation-orphan", e, "A compensation activity needs a compensation boundary association",
        )
      }
      check_activity_rules(doc, e, graph, report)
      check_task_contract(doc, e, report, warn)
    } else if kind(e, "MultiInstanceLoopCharacteristics") ||
      kind(e, "StandardLoopCharacteristics") {
      check_loop(doc, e, report, warn)
    } else if kind(e, "EventBasedGateway") &&
      attr(e, "eventGatewayType") == "Parallel" &&
      !is_true(doc, e, "instantiate") {
      report(
        "event-gateway-type", e, "A parallel event-based gateway must instantiate the process",
      )
    } else if kind(e, "TimerEventDefinition") {
      if doc
        .children(e)
        .filter(child => {
          child.node.uri == @model.bpmn &&
          ["timeDate", "timeDuration", "timeCycle"].contains(
            child.node.name_part,
          )
        })
        .length() >
        1 {
        report(
          "timer-choice", e, "Timer date, duration and cycle are mutually exclusive",
        )
      }
    } else if is_a(doc, e, "Event") {
      let defs = event_defs(doc, e)
      let unresolved = has_unknown_definition(doc, e)
      if kind(e, "IntermediateCatchEvent") && !unresolved && defs.is_empty() {
        report(
          "intermediate-catch-trigger", e, "A none intermediate event is a throw, not a catch",
        )
      }
      if kind(e, "StartEvent") &&
        ["false", "0"].contains(xml_token(attr(e, "isInterrupting"))) &&
        !doc
        .parent(e)
        .map(p => {
          is_a(doc, p, "SubProcess") && is_true(doc, p, "triggeredByEvent")
        })
        .unwrap_or(false) {
        warn(
          "start-interruption", e, "Non-interruption is ignored outside event subprocess starts",
        )
      }
      if is_true(doc, e, "parallelMultiple") && defs.length() < 2 && !unresolved {
        report(
          "parallel-multiple", e, "A parallel multiple event requires multiple triggers",
        )
      }
      if !defs.is_empty() && !unresolved {
        check_handler(doc, e, defs, handlers, report)
        check_event_data(doc, e, defs, report)
      }
      for def in defs {
        check_throw_code(doc, e, def, report)
        check_event_contract(doc, e, def, report, warn)
        if kind(def, "ConditionalEventDefinition") {
          check_start_condition(doc, e, def, report)
          if in_executable_process(doc, e) &&
            !doc
            .children(def)
            .any(child => {
              child.node.uri == @model.bpmn &&
              child.node.name_part == "condition" &&
              is_a(doc, child, "FormalExpression") &&
              !child.node.text().trim().is_empty()
            }) {
            report(
              "conditional-formal", e, "An executable conditional trigger requires a formal expression",
            )
          }
        }
        if kind(def, "CompensateEventDefinition") {
          check_compensation(doc, e, def, associations, compensable, report)
        }
        if kind(def, "MessageEventDefinition") &&
          attr(def, "messageRef") == "" &&
          in_executable_process(doc, e) {
          warn(
            "executable-message", e, "An executable process needs an explicit message reference for this trigger",
          )
        }
      }
    }
  }
}

///|
// §10.5.5, Tables 10.99 and 10.101. Use the scope of the event using
// the definition. A global definition can serve both executable and
// descriptive processes, including through an eventDefinitionRef.
fn check_event_contract(
  doc : Document,
  event : Entry,
  def : Entry,
  report : Report,
  warn : Report,
) -> Unit {
  let executable = in_executable_process(doc, event)
  if kind(def, "MessageEventDefinition") {
    let operation = doc
      .references_from(def)
      .iter()
      .find_first(r => {
        r.descriptor.uri == @model.bpmn && r.property == "operationRef"
      })
    if executable && operation is None {
      warn(
        "executable-event-operation", event, "Specify an operation for the message event in an executable process",
      )
    }
    if operation is Some(reference) &&
      reference.target is Some(op) &&
      endpoint(doc, def, "messageRef") is Some(message) &&
      kind(op, "Operation") {
      let messages = doc
        .references_from(op)
        .filter(r => {
          r.descriptor.uri == @model.bpmn &&
          (r.property == "inMessageRef" || r.property == "outMessageRef")
        })
      if !messages.is_empty() &&
        messages.all(r => r.target is Some(t) && t.index != message.index) {
        report(
          "event-operation-message", event, "The event message is neither input nor output of the referenced operation",
        )
      }
    }
  } else if executable &&
    kind(def, "SignalEventDefinition") &&
    attr(def, "signalRef").trim().is_empty() {
    warn(
      "executable-event-signal", event, "Specify the signal used by this executable event",
    )
  } else if executable && kind(def, "TimerEventDefinition") {
    let specs = doc
      .children(def)
      .filter(c => {
        c.node.uri == @model.bpmn &&
        ["timeDate", "timeDuration", "timeCycle"].contains(c.node.name_part)
      })
    if specs.is_empty() ||
      specs.any(s => {
        s.node.text().trim().is_empty() && s.node.children().is_empty()
      }) {
      warn(
        "timer-expression", event, "An executable timer needs a nonempty date, duration or cycle expression",
      )
    }
    for spec in specs {
      let value = spec.node.text().trim()
      if !value.is_empty() &&
        spec.node.children().is_empty() &&
        attr(spec, "language") == "" &&
        !timer_literal_possible(spec.node.name_part, value) {
        report(
          "timer-literal", event, "The literal timer value is inconsistent with its ISO 8601 timer type",
        )
      }
    }
  }
  if kind(def, "CompensateEventDefinition") && is_a(doc, event, "CatchEvent") {
    let flag = if kind(event, "BoundaryEvent") {
      "cancelActivity"
    } else {
      "isInterrupting"
    }
    if event.node.get(flag) is Some(_) {
      warn(
        "compensation-interruption",
        event,
        flag + " has no effect on a compensation catch",
      )
    }
  }
}

///|
// Only diagnose unambiguous ISO-looking literals. A formal expression
// may instead be a variable, a function, or a vendor-specific language.
// Do not apply the simulator's stricter positive-duration subset here.
fn timer_literal_possible(kind : String, value : StringView) -> Bool {
  guard value
    .iter()
    .all(c => {
      (c >= '0' && c <= '9') || "PYMWDTHSRZ.,:+-/".contains(c.to_string())
    }) else {
    return true
  }
  if value.has_prefix("R") {
    if !value.contains("/") {
      return true
    }
    if kind != "timeCycle" {
      return false
    }
    let fields = value.split("/").to_array()
    guard fields.length() == 2 || fields.length() == 3 else { return false }
    guard fields[0] is ['R', .. repeat] &&
      repeat.iter().all(c => c >= '0' && c <= '9') else {
      return false
    }
    for i in 1..<fields.length() {
      if fields[i].is_empty() || fields[i].has_prefix("R") {
        return false
      }
      if !timer_calendar_possible(fields[i]) ||
        (fields[i].has_prefix("P") && !timer_duration_possible(fields[i])) {
        return false
      }
    }
    return true
  }
  if value.has_prefix("P") {
    if !value.iter().any(c => c >= '0' && c <= '9') {
      return true
    }
    return kind == "timeDuration" && timer_duration_possible(value)
  }
  // Reject date literals in a duration or repetition field. Other
  // expressions, e.g. numeric XPath arithmetic, remain unevaluated.
  if value is [_, _, _, _, '-', _, _, '-', _, _, 'T', ..] {
    return kind == "timeDate" && timer_calendar_possible(value)
  }
  true
}

///|
// Check an extended calendar date only when an ISO date-time separator
// disambiguates it from subtraction. Other ISO representations, time
// zone rules and the results of dynamic expressions remain unchecked.
fn timer_calendar_possible(value : StringView) -> Bool {
  guard value is [a, b, c, d, '-', e, f, '-', g, h, 'T', .. clock] &&
    [a, b, c, d, e, f, g, h].all(x => x >= '0' && x <= '9') else {
    return true
  }
  fn pair(x : Char, y : Char) -> Int32 {
    (x.to_int() - 48) * 10 + y.to_int() - 48
  }
  let year = pair(a, b) * 100 + pair(c, d)
  let month = pair(e, f)
  let day = pair(g, h)
  let days = match month {
    2 =>
      if year % 400 == 0 || (year % 4 == 0 && year % 100 != 0) {
        29
      } else {
        28
      }
    4 | 6 | 9 | 11 => 30
    1 | 3 | 5 | 7 | 8 | 10 | 12 => 31
    _ => return false
  }
  if day == 0 || day > days || clock.is_empty() {
    return false
  }
  if clock is [i, j, ':', k, l, .. tail] &&
    [i, j, k, l].all(x => x >= '0' && x <= '9') {
    let hour = pair(i, j)
    let minute = pair(k, l)
    if hour > 24 || minute > 59 || (hour == 24 && minute != 0) {
      return false
    }
    if tail is [':', m, n, ..] && [m, n].all(x => x >= '0' && x <= '9') {
      let seconds = pair(m, n)
      if seconds > 60 || (hour == 24 && seconds != 0) {
        return false
      }
    }
  }
  true
}

///|
fn timer_duration_possible(value : StringView) -> Bool {
  guard value is ['P', .. body] else { return false }
  if body.contains("-") || body.contains(":") {
    return true
  }
  let mut time = false
  let mut digits = false
  let mut decimal = false
  let mut ended = false
  let mut last = 0
  for c in body {
    if ended {
      return false
    }
    if c >= '0' && c <= '9' {
      digits = true
      continue
    }
    if c == 'T' && !time && !digits && !decimal {
      time = true
      continue
    }
    if (c == '.' || c == ',') && digits && !decimal {
      decimal = true
      digits = false
      continue
    }
    guard digits else { return false }
    let unit = match (time, c) {
      (false, 'Y') => 1
      (false, 'M') => 2
      (false, 'W') if last == 0 => 3
      (false, 'D') => 4
      (true, 'H') => 5
      (true, 'M') => 6
      (true, 'S') => 7
      _ => return false
    }
    if unit <= last {
      return false
    }
    last = unit
    ended = decimal || c == 'W'
    digits = false
    decimal = false
  }
  !digits && !decimal && last > (if time { 4 } else { 0 })
}

///|
// §10.8. Each LaneSet defines an independent partition. The same
// FlowNode can be represented in a parent and a nested set.
fn check_lane_members(
  doc : Document,
  lanes : Entry,
  report : Report,
  warn : Report,
) -> Unit {
  let partitions : Set[Int32] = Set([])
  let members = children_of(doc, lanes, "Lane")
  let mut partitioned = 0
  for lane in members {
    let embedded = has_child(lane, "partitionElement")
    let referenced = attr(lane, "partitionElementRef") != ""
    if embedded || referenced {
      partitioned += 1
    }
    if embedded && referenced {
      warn(
        "lane-partition-source", lane, "Choose the embedded partition element or the partition reference",
      )
    }
    if endpoint(doc, lane, "partitionElementRef") is Some(item) {
      if partitions.contains(item.index) {
        warn(
          "lane-partition-instance", lane, "Sibling lanes refer to the same partition element",
        )
      }
      partitions.insert(item.index)
    }
  }
  if partitioned > 0 && partitioned < members.length() {
    report(
      "lane-partition-incomplete", lanes, "When a lane set defines a partition, each lane needs a partition element of the same type",
    )
  }
}
