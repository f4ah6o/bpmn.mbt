///|
/// The type of a QName or IDREF target is generally not checked by XSD.
/// Leave external/unresolved names to the import and reference diagnostics.
fn check_collaboration_rules(
  doc : Document,
  active : Map[Int32, Bool],
  refs : Array[@model.Reference],
  report : Report,
  warn : Report,
) -> Unit {
  let grouped : Map[Int32, Array[@model.Reference]] = Map([])
  let lanes : Map[(Int32, Int32), Bool] = Map([])
  for r in refs {
    let e = r.owner
    grouped.get_or_init(e.index, fn() { [] }).push(r)
    guard r.target is Some(t) else { continue }
    if kind(e, "Lane") && r.property == "flowNodeRef" && e.parent is Some(set) {
      let key = (set, t.index)
      if lanes.contains(key) {
        report(
          "lane-duplicate", e, "A flow node can occur only once in a lane set",
        )
      }
      lanes[key] = true
    }
    if kind(e, "InputSet") || kind(e, "OutputSet") {
      if e.parent != t.parent || !doc.is_a(t, r.descriptor.kind) {
        report(
          "io-set", e, "A set reference must use the correct element in the same input/output specification",
        )
      }
      continue
    }
    if is_a(doc, e, "DataAssociation") || kind(e, "ConversationLink") {
      continue
    }
    let code = match r.property {
      "processRef" => "participant-process"
      "messageRef" | "inMessageRef" | "outMessageRef" => "message-reference"
      "dataObjectRef"
      | "dataStoreRef"
      | "itemSubjectRef"
      | "itemRef"
      | "loopDataInputRef"
      | "loopDataOutputRef"
      | "inputDataRef"
      | "outputDataRef" => "data-reference"
      "interfaceRef"
      | "supportedInterfaceRef"
      | "operationRef"
      | "endPointRefs"
      | "resourceRef"
      | "parameterRef"
      | "categoryValueRef"
      | "correlationKeyRef"
      | "correlationPropertyRef"
      | "supports"
      | "definitionalCollaborationRef"
      | "errorRef"
      | "escalationRef"
      | "signalRef" => "reference-type"
      "participantRef"
      | "messageFlowRefs"
      | "messageFlowRef"
      | "innerParticipantRef"
      | "outerParticipantRef"
      | "innerConversationNodeRef"
      | "outerConversationNodeRef"
      | "innerMessageFlowRef"
      | "outerMessageFlowRef"
      | "calledCollaborationRef"
      | "calledChoreographyRef"
      | "choreographyRef"
      | "initiatingParticipantRef" => "collaboration-reference"
      _ => continue
    }
    if !doc.is_a(t, r.descriptor.kind) ||
      (r.property == "calledCollaborationRef" && is_a(doc, t, "Choreography")) {
      report(
        code,
        e,
        r.property + " requires a " + r.descriptor.kind + " target",
      )
    } else if kind(e, "ParticipantAssociation") &&
      doc.parent(e) is Some(call) &&
      (kind(call, "CallConversation") || kind(call, "CallChoreography")) {
      let link = if kind(call, "CallConversation") {
        "calledCollaborationRef"
      } else {
        "calledChoreographyRef"
      }
      let expected = if r.property == "innerParticipantRef" {
        endpoint(doc, call, link).map(c => c.index)
      } else {
        ancestor_of_type(doc, call, "Collaboration")
      }
      if expected is Some(_) && t.parent != expected {
        report(
          "participant-mapping", e, "Inner and outer participants must belong to the called and calling collaborations respectively",
        )
      }
    } else if r.property == "dataObjectRef" && !data_visible(doc, e, t) {
      report(
        "data-scope", e, "Data object is outside the enclosing process or subprocess scope",
      )
    } else if is_a(doc, e, "ConversationNode") &&
      (r.property == "participantRef" || r.property == "messageFlowRefs") &&
      ancestor_of_type(doc, e, "Collaboration") != t.parent {
      report(
        "conversation-scope", e, "A conversation must use participants and message flows in its collaboration",
      )
    }
  }
  for e in doc.entries {
    if !active.contains(e.index) {
      continue
    }
    if kind(e, "ParticipantMultiplicity") {
      let minimum = match doc.attribute(e, "minimum") {
        Some(Number(n, ..)) => n
        _ => 0.0
      }
      if minimum < 0.0 ||
        (
          attr(e, "maximum") != "" &&
          doc.attribute(e, "maximum") is Some(Number(n, ..)) &&
          (n < 1.0 || n < minimum)
        ) {
        report(
          "participant-multiplicity", e, "Participant minimum must be nonnegative and an explicit maximum must be positive and at least the minimum",
        )
      }
    } else if kind(e, "ConversationLink") {
      guard endpoint(doc, e, "sourceRef") is Some(a) &&
        endpoint(doc, e, "targetRef") is Some(b) else {
        continue
      }
      if !is_a(doc, a, "InteractionNode") ||
        !is_a(doc, b, "InteractionNode") ||
        is_a(doc, a, "ConversationNode") == is_a(doc, b, "ConversationNode") {
        report(
          "conversation-link", e, "A conversation link joins one conversation node and one other interaction node",
        )
      } else {
        for node in [a, b] {
          if (is_a(doc, node, "ConversationNode") || kind(node, "Participant")) &&
            ancestor_of_type(doc, node, "Collaboration") != e.parent {
            report(
              "conversation-scope", e, "A conversation link cannot cross collaborations",
            )
            break
          }
        }
      }
    } else if kind(e, "DataObject") &&
      endpoint(doc, e, "itemSubjectRef") is Some(item) &&
      is_true(doc, e, "isCollection") != is_true(doc, item, "isCollection") {
      warn(
        "data-collection", e, "Data object and item definition must agree on isCollection",
      )
    } else if grouped.get(e.index) is Some(owner_refs) {
      if is_a(doc, e, "DataAssociation") {
        check_data_association(doc, e, owner_refs, report, warn)
      } else if kind(e, "InputSet") || kind(e, "OutputSet") {
        let members : Map[Int32, Bool] = Map([])
        for r in owner_refs {
          if (r.property == "dataInputRefs" || r.property == "dataOutputRefs") &&
            r.target is Some(t) {
            members[t.index] = true
          }
        }
        for r in owner_refs {
          if (
              r.property.has_prefix("optional") ||
              r.property.has_prefix("whileExecuting")
            ) &&
            r.target is Some(t) &&
            !members.contains(t.index) {
            report(
              "io-member", e, "Optional and while-executing references must belong to the set",
            )
          }
        }
      }
    }
  }
}

///|
/// An enclosing process or subprocess supplies data to its descendants.
fn data_visible(doc : Document, owner : Entry, item : Entry) -> Bool {
  for current = doc.parent(owner) {
    guard current is Some(parent) else { return false }
    if item.parent == Some(parent.index) {
      return true
    }
    continue doc.parent(parent)
  }
}

///|
fn check_data_association(
  doc : Document,
  e : Entry,
  refs : Array[@model.Reference],
  report : Report,
  warn : Report,
) -> Unit {
  guard doc.parent(e) is Some(host) else { return }
  let input = kind(e, "DataInputAssociation")
  let sources = []
  let mut target = None
  for r in refs {
    guard r.target is Some(t) else { continue }
    if r.property == "sourceRef" {
      sources.push(t)
    } else if r.property == "targetRef" {
      target = Some(t)
    } else {
      continue
    }
    if !is_a(doc, t, "ItemAwareElement") {
      report(
        "data-reference", e, "Association endpoints must be item-aware elements",
      )
      continue
    }
    let port = if input { "DataInput" } else { "DataOutput" }
    if (r.property == "targetRef") == input {
      // Property is also used as a local implicit port by BPMN editors.
      if !(kind(t, port) || kind(t, "Property")) ||
        !(t.parent == Some(host.index) ||
        (
          doc.parent(t) is Some(spec) &&
          kind(spec, "InputOutputSpecification") &&
          spec.parent == Some(host.index)
        )) {
        report(
          "data-port",
          e,
          "Association must use a local " + port + " or property",
        )
      }
    } else if (
        kind(t, "DataObject") ||
        kind(t, "DataObjectReference") ||
        kind(t, "DataStoreReference") ||
        kind(t, "Property")
      ) &&
      !data_visible(doc, e, t) {
      report("data-scope", e, "Data item is outside the association's scope")
    } else if (kind(t, "DataInput") || kind(t, "DataOutput")) &&
      doc.parent(t) is Some(spec) &&
      kind(spec, "InputOutputSpecification") &&
      doc.parent(spec) is Some(container) &&
      kind(container, "Process") &&
      (
        kind(t, "DataInput") != input ||
        ancestor_of_type(doc, e, "Process") != Some(container.index)
      ) {
      report(
        "data-port", e, "Process inputs can only be read and process outputs can only be written within their process",
      )
    }
  }
  if !has_child(e, "transformation") {
    if sources.length() > 1 {
      report(
        "data-transformation", e, "Multiple association sources require a transformation",
      )
    } else if sources.length() == 1 &&
      target is Some(dst) &&
      endpoint(doc, sources[0], "itemSubjectRef") is Some(a) &&
      endpoint(doc, dst, "itemSubjectRef") is Some(b) &&
      a.index != b.index {
      warn(
        "data-transformation", e, "Different item definitions require a transformation",
      )
    }
  }
}
