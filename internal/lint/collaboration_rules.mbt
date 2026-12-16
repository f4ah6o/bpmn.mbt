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
  check_interactions(doc, active, grouped, report)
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

///|
/// BPMN 2.0.2 tables 8.45 and 9.1. Semantic.xsd uses a single flowElement
/// substitution group and shares the collaboration content model.
fn check_interactions(
  doc : Document,
  active : Map[Int32, Bool],
  grouped : Map[Int32, Array[@model.Reference]],
  report : Report,
) -> Unit {
  let peers : Map[Int32, Array[(Entry, Entry?)]] = Map([])
  for link in doc.entries {
    guard active.contains(link.index) && kind(link, "ConversationLink") else {
      continue
    }
    let a = endpoint(doc, link, "sourceRef")
    let b = endpoint(doc, link, "targetRef")
    // Keep an unresolved peer as evidence of an incomplete import. It must
    // not reduce the apparent cardinality of a link-only conversation.
    for pair in [(a, b), (b, a)] {
      if pair.0 is Some(topic) && is_a(doc, topic, "ConversationNode") {
        peers.get_or_init(topic.index, fn() { [] }).push((link, pair.1))
      }
    }
  }
  for e in doc.entries {
    if !active.contains(e.index) {
      continue
    }
    if is_a(doc, e, "FlowElementsContainer") {
      let dance = is_a(doc, e, "Choreography") || kind(e, "SubChoreography")
      for child in doc.children(e) {
        if !active.contains(child.index) {
          continue
        }
        if (
            dance &&
            (
              is_a(doc, child, "Activity") ||
              is_a(doc, child, "DataAssociation") ||
              kind(child, "DataObject") ||
              kind(child, "DataObjectReference")
            )
          ) ||
          (!dance && is_a(doc, child, "ChoreographyActivity")) {
          report(
            "flow-container-member", child, "Flow element is not permitted in this kind of flow container",
          )
        }
      }
    }
    if is_a(doc, e, "Collaboration") {
      let links = grouped
        .get(e.index)
        .unwrap_or([])
        .filter(r => r.property == "choreographyRef")
      if !links.is_empty() && !kind(e, "Collaboration") {
        report(
          "collaboration-choreography", e, "Global conversations and choreographies cannot include choreography references",
        )
      }
      for link in links {
        if link.target is Some(inner) &&
          is_a(doc, inner, "Choreography") &&
          is_true(doc, inner, "isClosed") != is_true(doc, e, "isClosed") {
          report(
            "collaboration-closed", e, "A collaboration and its referenced choreography must agree on isClosed",
          )
        }
      }
      check_mappings(doc, e, links, grouped, report)
    } else if is_a(doc, e, "ConversationNode") {
      if doc.parent(e) is Some(parent) && kind(parent, "GlobalConversation") {
        report(
          "global-conversation-member", e, "A global conversation must not contain conversation nodes",
        )
      }
      check_conversation_members(
        doc,
        e,
        grouped,
        peers.get(e.index).unwrap_or([]),
        report,
      )
    } else if kind(e, "Lane") &&
      endpoint(doc, e, "partitionElementRef") is Some(topic) &&
      is_a(doc, topic, "ConversationNode") {
      check_conversation_lane(doc, e, topic, grouped, report)
    }
  }
}

///|
/// A process may be instantiated by multiple participants. Preserve every
/// candidate so an ambiguous pool does not become a spurious mismatch.
fn interaction_owners(
  doc : Document,
  collaboration : Entry,
  node : Entry,
) -> Array[Entry] {
  if kind(node, "Participant") {
    if node.parent == Some(collaboration.index) {
      [node]
    } else {
      []
    }
  } else if ancestor_of_type(doc, node, "Process") is Some(process) {
    children_of(doc, collaboration, "Participant").filter(p => {
      endpoint(doc, p, "processRef").map(t => t.index) == Some(process)
    })
  } else {
    []
  }
}

///|
/// Tables 9.7, 9.9 and 9.14. Participant mappings are also permitted for
/// called processes, so only a choreography's own participants require a
/// choreographyRef. A missing external document cannot disprove a mapping.
fn check_mappings(
  doc : Document,
  outer : Entry,
  links : Array[@model.Reference],
  grouped : Map[Int32, Array[@model.Reference]],
  report : Report,
) -> Unit {
  let mappings : Map[Int32, Set[Int32]] = Map([])
  let pairs : Array[(Entry, Entry, Entry)] = []
  for association in doc.children(outer) {
    if !kind(association, "ParticipantAssociation") &&
      !kind(association, "ConversationAssociation") &&
      !kind(association, "MessageFlowAssociation") {
      continue
    }
    let refs = grouped.get(association.index).unwrap_or([])
    guard refs
      .iter()
      .find_first(r => r.property.has_prefix("inner"))
      .bind(r => r.target)
      is Some(inner) &&
      refs
      .iter()
      .find_first(r => r.property.has_prefix("outer"))
      .bind(r => r.target)
      is Some(mapped_outer) &&
      ancestor_of_type(doc, inner, "Collaboration") is Some(owner) else {
      continue
    }
    let wrong_inner = is_a(doc, doc.entries[owner], "Choreography") &&
      !links.any(r => {
        r.target is None || r.target.map(c => c.index) == Some(owner)
      })
    if ancestor_of_type(doc, mapped_outer, "Collaboration") != Some(outer.index) ||
      wrong_inner ||
      (owner == outer.index && !kind(association, "ParticipantAssociation")) {
      report(
        "collaboration-mapping", association, "Outer element must belong to this collaboration and inner element to the referenced model",
      )
    } else if kind(association, "ParticipantAssociation") {
      mappings
      .get_or_init(inner.index, fn() { Set([]) })
      .insert(mapped_outer.index)
    } else if kind(association, "MessageFlowAssociation") {
      pairs.push((association, inner, mapped_outer))
    }
  }
  for pair in pairs {
    let (association, inner, mapped_outer) = pair
    for role in ["sourceRef", "targetRef"] {
      if endpoint(doc, inner, role) is Some(p) &&
        mappings.get(p.index) is Some(mapped) &&
        endpoint(doc, mapped_outer, role) is Some(target) {
        let candidates = interaction_owners(doc, outer, target)
        if !candidates.is_empty() &&
          !candidates.any(c => mapped.contains(c.index)) {
          report(
            "message-flow-mapping", association, "Mapped message flows must preserve sender and receiver roles",
          )
          break
        }
      }
    }
  }
}

///|
/// Table 9.10 and §9.5.4. Some serializations only supply conversation links
/// or message flows. Do not interpret an omitted participant list as empty.
fn check_conversation_members(
  doc : Document,
  topic : Entry,
  grouped : Map[Int32, Array[@model.Reference]],
  peers : Array[(Entry, Entry?)],
  report : Report,
) -> Unit {
  guard ancestor_of_type(doc, topic, "Collaboration") is Some(owner) else {
    return
  }
  let refs = grouped.get(topic.index).unwrap_or([])
  let flows = refs.filter(r => r.property == "messageFlowRefs")
  if kind(topic, "CallConversation") && !flows.is_empty() {
    report(
      "call-conversation-message", topic, "A call conversation obtains its message flows from the called collaboration",
    )
  }
  let members = refs.filter(r => r.property == "participantRef")
  if members.any(r => r.target is None) {
    return
  }
  if members.is_empty() {
    if kind(topic, "Conversation") && flows.is_empty() {
      let implied : Set[Int32] = Set([])
      for pair in peers {
        guard pair.1 is Some(peer) else { return }
        let candidates = interaction_owners(doc, doc.entries[owner], peer)
        guard candidates is [participant] else { return }
        implied.insert(participant.index)
      }
      if implied.length() < 2 {
        report(
          "conversation-participants", topic, "A conversation must involve at least two distinct participants",
        )
      }
    }
    return
  }
  let listed : Set[Int32] = Set([])
  for r in members {
    if r.target is Some(p) {
      listed.insert(p.index)
    }
  }
  if listed.length() < 2 {
    report(
      "conversation-participants", topic, "A conversation must involve at least two distinct participants",
    )
    return
  }
  for pair in peers {
    guard pair is (link, Some(peer)) else { continue }
    let candidates = interaction_owners(doc, doc.entries[owner], peer)
    if !candidates.is_empty() && !candidates.any(p => listed.contains(p.index)) {
      report(
        "conversation-participants", link, "Conversation link involves a participant outside its conversation",
      )
    }
  }
  for flow in flows {
    guard flow.target is Some(f) && f.parent == Some(owner) else { continue }
    for role in ["sourceRef", "targetRef"] {
      guard endpoint(doc, f, role) is Some(node) else { continue }
      let parties = interaction_owners(doc, doc.entries[owner], node)
      if !parties.is_empty() && !parties.any(p => listed.contains(p.index)) {
        report(
          "conversation-participants", topic, "Message flow involves a participant outside its conversation",
        )
        return
      }
    }
  }
}

///|
/// §9.6. Follow nested subprocesses and resolved calls, including recursion.
/// Apply the constraint only in the collaboration containing the conversation.
fn check_conversation_lane(
  doc : Document,
  lane : Entry,
  topic : Entry,
  grouped : Map[Int32, Array[@model.Reference]],
  report : Report,
) -> Unit {
  guard ancestor_of_type(doc, topic, "Collaboration") is Some(owner) else {
    return
  }
  let pending : Array[Entry] = []
  let lanes = [lane]
  while lanes.pop() is Some(partition) {
    for reference in grouped.get(partition.index).unwrap_or([]) {
      if reference.property == "flowNodeRef" && reference.target is Some(node) {
        pending.push(node)
      }
    }
    for set in children_of(doc, partition, "LaneSet") {
      for nested in children_of(doc, set, "Lane") {
        lanes.push(nested)
      }
    }
  }
  let nodes : Set[Int32] = Set([])
  while pending.pop() is Some(node) {
    if nodes.contains(node.index) {
      continue
    }
    nodes.insert(node.index)
    if is_a(doc, node, "FlowElementsContainer") {
      for child in children_of(doc, node, "FlowNode") {
        pending.push(child)
      }
    } else if kind(node, "CallActivity") &&
      endpoint(doc, node, "calledElement") is Some(called) &&
      kind(called, "Process") {
      pending.push(called)
    }
  }
  let messages : Set[Int32] = Set([])
  let topics = [topic]
  while topics.pop() is Some(current) {
    if kind(current, "CallConversation") {
      return
    }
    for reference in grouped.get(current.index).unwrap_or([]) {
      if reference.property == "messageFlowRefs" {
        guard reference.target is Some(flow) else { return }
        messages.insert(flow.index)
      }
    }
    for child in children_of(doc, current, "ConversationNode") {
      topics.push(child)
    }
  }
  for flow in children_of(doc, doc.entries[owner], "MessageFlow") {
    if !messages.contains(flow.index) &&
      ["sourceRef", "targetRef"].any(role => {
        endpoint(doc, flow, role)
        .map(n => nodes.contains(n.index))
        .unwrap_or(false)
      }) {
      report(
        "conversation-lane", flow, "Messages exchanged by nodes of a conversation lane must belong to its conversation",
      )
    }
  }
}
