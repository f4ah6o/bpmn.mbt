///|
using @model {type Entry}

///|
fn insert_choreography_child(dance : Entry, node : @tree.Element) -> Unit {
  let content = dance.node.content
  let index = content
    .search_by(item => {
      match item {
        @tree.Child(c) if c.uri == @model.bpmn =>
          !["documentation", "extensionElements", "participant"].contains(
            c.name_part,
          ) &&
          !(node.name_part == "messageFlow" && c.name_part == "messageFlow")
        _ => false
      }
    })
    .unwrap_or(content.length())
  content.insert(index, @tree.Child(node))
}

///|
pub fn create_choreography_participant(
  doc : Document,
  parent : String,
  key : String,
  name : String,
) -> Unit raise Failure {
  available(doc, key)
  let dance = required(doc, parent)
  guard is_a(doc, dance, "Choreography") else {
    raise fail("invalid-choreography", "Choose a choreography", id=parent)
  }
  let party = model_node("participant")
  party.set("id", key)
  if name != "" {
    party.set("name", name)
  }
  insert_choreography_child(dance, party)
}

///|
/// Nested activities use the outer choreography's participant and flow lists.
fn choreography_scope(
  doc : Document,
  container : Entry,
  parties : Array[String],
) -> Entry raise Failure {
  let mut cursor = Some(container)
  while cursor is Some(scope) {
    if is_a(doc, scope, "Choreography") {
      return scope
    }
    guard kind(scope, "SubChoreography") else { break }
    let refs = doc.references_from(scope)
    for party in parties {
      if !refs.any(r => {
          r.property == "participantRef" &&
          r.target.bind(e => e.id()) == Some(party)
        }) {
        raise fail(
          "invalid-participant",
          "Participant must appear on the enclosing sub-choreography",
          id=party,
        )
      }
    }
    cursor = doc.parent(scope)
  }
  raise fail(
    "invalid-choreography",
    "Expected a choreography or sub-choreography",
    id=id(container),
  )
}

///|
/// Choreography tasks have exactly two parties. Sub and call activities may
/// have more. The first key is the initiator, remaining keys are participants.
fn validate_parties(
  doc : Document,
  dance : Entry,
  parties : Array[String],
  task : Bool,
) -> Unit raise Failure {
  guard parties.length() >= 2 && (!task || parties.length() == 2) else {
    raise fail(
      "invalid-choreography",
      "Expected two parties for a task or at least two for a sub or call choreography",
      id=id(dance),
    )
  }
  let seen : Set[String] = Set([])
  for key in parties {
    let party = required(doc, key)
    guard kind(party, "Participant") &&
      party.parent == Some(dance.index) &&
      !seen.contains(key) else {
      raise fail(
        "invalid-participant",
        "Expected distinct participants of the same choreography",
        id=key,
      )
    }
    seen.insert(key)
  }
}

///|
fn set_parties(node : @tree.Element, parties : Array[String]) -> Unit {
  node.set("initiatingParticipantRef", parties[0])
  remove_children(node, c => {
    c.uri == @model.bpmn && c.name_part == "participantRef"
  })
  let index = node.content
    .search_by(item => {
      match item {
        @tree.Child(c) if c.uri == @model.bpmn =>
          ![
            "documentation", "extensionElements", "auditing", "monitoring", "categoryValueRef",
            "incoming", "outgoing",
          ].contains(c.name_part)
        _ => false
      }
    })
    .unwrap_or(node.content.length())
  for i, key in parties {
    let ref_node = model_node("participantRef")
    ref_node.set_text(key)
    node.content.insert(index + i, @tree.Child(ref_node))
  }
}

///|
fn choreography_bands(
  doc : Document,
  plane : Entry,
  host_id : String,
  bounds : @di.Bounds,
  parties : Array[String],
  used : Map[String, Bool],
  request : Bool?,
  reply : Bool?,
) -> Unit raise Failure {
  let old : Map[String, Entry] = Map([])
  let mut initiating_visible = false
  let mut responding_visible = false
  for entry in doc.children(plane) {
    if entry.kind == "bpmndi:BPMNShape" &&
      node_ref(doc, entry, "choreographyActivityShape") == host_id {
      let key = node_ref(doc, entry, "bpmnElement")
      if key == "" || old.contains(key) {
        raise fail(
          "ambiguous-band",
          "Participant bands must resolve uniquely",
          id=host_id,
        )
      }
      old[key] = entry
      if is_true(doc, entry, "isMessageVisible") {
        if attr(entry, "participantBandKind").has_suffix("non_initiating") {
          responding_visible = true
        } else {
          initiating_visible = true
        }
      }
    }
  }
  // Preserve authored ids, styling and label positions for retained participants.
  let count = parties.length()
  let h = 20.0.min(bounds.height / (count + 1).to_double())
  for i, key in parties {
    let pos = if i == 0 {
      "top_initiating"
    } else if i == count - 1 {
      "bottom_non_initiating"
    } else {
      "middle_non_initiating"
    }
    let box : @di.Bounds = {
      x: bounds.x,
      y: if i == 0 {
        bounds.y
      } else {
        bounds.y + bounds.height - (count - i).to_double() * h
      },
      width: bounds.width,
      height: h,
    }
    let band = match old.get(key) {
      Some(existing) => {
        guard bounds_node(existing) is Some(geo) &&
          @di.read_bounds(geo) is Some(before) else {
          raise fail(
            "invalid-geometry",
            "Cannot reposition a band without its bounds",
            id=host_id,
          )
        }
        @di.set_bounds(geo, box)
        if @model_ops.own_child(existing.node, @model.bpmndi, "BPMNLabel").bind(label => {
              @model_ops.own_child(label, @model.dc, "Bounds")
            },
          )
          is Some(label) &&
          @di.read_bounds(label) is Some(b) {
          @di.set_bounds(label, {
            ..b,
            x: b.x + box.x - before.x,
            y: b.y + box.y - before.y,
          })
        }
        existing.node
      }
      None => {
        let fresh = @di.make_shape(
          key,
          @di.fresh_id(doc, used, host_id + "_band"),
          box,
          false,
        )
        plane.node.append(fresh)
        fresh
      }
    }
    band.set("participantBandKind", pos)
    band.set("choreographyActivityShape", host_id)
    if (i == 0 && request.unwrap_or(initiating_visible)) ||
      (i == 1 && count == 2 && reply.unwrap_or(responding_visible)) {
      band.set("isMessageVisible", "true")
    } else {
      band.unset("isMessageVisible")
    }
  }
  for key, entry in old {
    if !parties.contains(key) {
      if doc
        .references()
        .any(r => r.target.map(t => t.index) == Some(entry.index)) {
        raise fail(
          "referenced-band",
          "Cannot remove an externally referenced participant band",
          id=id(entry),
        )
      }
      remove_children(plane.node, c => {
        physical_equal(c.content, entry.node.content)
      })
    }
  }
}

///|
fn ensure_message(doc : Document, key : String) -> Unit raise Failure {
  if key != "" {
    let msg = required(doc, key)
    guard kind(msg, "Message") &&
      doc.parent(msg).map(e => kind(e, "Definitions")).unwrap_or(false) else {
      raise fail("invalid-message", "Expected a root Message", id=key)
    }
  }
}

///|
fn exchange(
  doc : Document,
  dance : Entry,
  activity : @tree.Element,
  used : Map[String, Bool],
  base : String,
  from : String,
  to : String,
  message : String?,
  prior : Entry?,
) -> Unit raise Failure {
  if message is Some(value) {
    ensure_message(doc, value)
  }
  let flow = match prior {
    Some(existing) => existing.node
    None => {
      let key = @di.fresh_id(doc, used, base + "_message")
      let flow = model_node("messageFlow")
      flow.set("id", key)
      insert_choreography_child(dance, flow)
      let link = model_node("messageFlowRef")
      link.set_text(key)
      activity.append(link)
      flow
    }
  }
  flow.set("sourceRef", from)
  flow.set("targetRef", to)
  // Leave imported (possibly external QName) message references intact on reassignment.
  match message {
    None => ()
    Some("") => flow.unset("messageRef")
    Some(value) => flow.set("messageRef", value)
  }
}

///|
pub fn create_choreography_activity(
  doc : Document,
  plane : Entry,
  parent : String,
  node_id : String,
  type_name : String,
  initiator : String,
  receiver : String,
  name : String,
  x : Double,
  y : Double,
  additional~ : Array[String] = [],
  request~ : String = "",
  response~ : String = "",
) -> Unit raise Failure {
  available(doc, node_id)
  let container = required(doc, parent)
  guard in_plane(doc, plane, container) else {
    raise fail(
      "invalid-choreography",
      "Choose a choreography in this diagram",
      id=node_id,
    )
  }
  let tag = match type_name {
    "ChoreographyTask" => "choreographyTask"
    "CallChoreography" => "callChoreography"
    "SubChoreography" => "subChoreography"
    _ =>
      raise fail(
        "unsupported-type",
        "Expected a choreography activity",
        id=node_id,
      )
  }
  let task = tag == "choreographyTask"
  let parties = [initiator, receiver, ..additional]
  let dance = choreography_scope(doc, container, parties)
  validate_parties(doc, dance, parties, task)
  if !task && (request != "" || response != "") {
    raise fail(
      "invalid-message",
      "Only a choreography task has message flows",
      id=node_id,
    )
  }
  let height = 60.0 + parties.length().to_double() * 20.0
  validate_extent(x, y, 150.0, height, node_id)
  let bounds : @di.Bounds = { x, y, width: 150.0, height, }
  let used : Map[String, Bool] = Map([])
  used[node_id] = true
  let activity = model_node(tag)
  activity.set("id", node_id)
  if name != "" {
    activity.set("name", name)
  }
  set_parties(activity, parties)
  let shape_id = @di.fresh_id(doc, used, node_id + "_di")
  plane.node.append(@di.make_shape(node_id, shape_id, bounds, false))
  choreography_bands(
    doc,
    plane,
    shape_id,
    bounds,
    parties,
    used,
    Some(request != ""),
    Some(response != ""),
  )
  if task {
    exchange(
      doc,
      dance,
      activity,
      used,
      node_id,
      initiator,
      receiver,
      Some(request),
      None,
    )
    if response != "" {
      exchange(
        doc,
        dance,
        activity,
        used,
        node_id,
        receiver,
        initiator,
        Some(response),
        None,
      )
    }
  }
  let content = container.node.content
  let index = if kind(container, "SubChoreography") {
    content
    .search_by(item => {
      match item {
        @tree.Child(c) if c.uri == @model.bpmn =>
          ["group", "textAnnotation", "association"].contains(c.name_part)
        _ => false
      }
    })
    .unwrap_or(content.length())
  } else {
    content.length()
  }
  content.insert(index, @tree.Child(activity))
}

///|
pub fn configure_choreography_activity(
  doc : Document,
  key : String,
  parties : Array[String],
  request : String?,
  response : String?,
) -> Unit raise Failure {
  let activity = required(doc, key)
  guard is_a(doc, activity, "ChoreographyActivity") &&
    doc.parent(activity) is Some(container) else {
    raise fail(
      "invalid-choreography",
      "Expected an activity in a choreography",
      id=key,
    )
  }
  let task = kind(activity, "ChoreographyTask")
  let dance = choreography_scope(doc, container, parties)
  validate_parties(doc, dance, parties, task)
  let used : Map[String, Bool] = Map([])
  if !task {
    for r in doc.references() {
      if r.owner.index != activity.index &&
        descendant(doc, r.owner, activity) &&
        (
          (
            r.property == "participantRef" &&
            is_a(doc, r.owner, "ChoreographyActivity")
          ) ||
          (
            r.property == "outerParticipantRef" &&
            kind(r.owner, "ParticipantAssociation")
          )
        ) &&
        r.target is Some(party) &&
        !parties.contains(id(party)) {
        raise fail(
          "invalid-participant",
          "Participant is still used inside the choreography activity",
          id=id(party),
        )
      }
    }
  }
  if task {
    let old = node_ref(doc, activity, "initiatingParticipantRef")
    let mut first : Entry? = None
    let mut second : Entry? = None
    let refs = doc.references()
    for r in refs {
      if r.owner.index != activity.index || r.property != "messageFlowRef" {
        continue
      }
      guard r.target is Some(flow) &&
        kind(flow, "MessageFlow") &&
        flow.parent == Some(dance.index) &&
        !refs.any(other => {
          other.owner.index != activity.index &&
          other.target.map(t => t.index) == Some(flow.index)
        }) else {
        raise fail(
          "invalid-message-flow",
          "Expected a local, unshared message flow",
          id=key,
        )
      }
      if node_ref(doc, flow, "sourceRef") == old && first is None {
        first = Some(flow)
      } else if node_ref(doc, flow, "targetRef") == old && second is None {
        if response == Some("") {
          @model.remove_reference(doc, r)
          remove_children(dance.node, c => {
            physical_equal(c.content, flow.node.content)
          })
        }
        second = Some(flow)
      } else {
        raise fail(
          "invalid-message-flow",
          "Expected one flow per direction",
          id=key,
        )
      }
    }
    exchange(
      doc,
      dance,
      activity.node,
      used,
      key,
      parties[0],
      parties[1],
      request,
      first,
    )
    if response != Some("") && (response is Some(_) || second is Some(_)) {
      exchange(
        doc,
        dance,
        activity.node,
        used,
        key,
        parties[1],
        parties[0],
        response,
        second,
      )
    }
  } else if request is Some(_) || response is Some(_) {
    raise fail(
      "invalid-message",
      "Only a choreography task has message flows",
      id=key,
    )
  }
  set_parties(activity.node, parties)
  for plane in planes(doc) {
    for host in doc.children(plane) {
      if host.kind == "bpmndi:BPMNShape" &&
        node_ref(doc, host, "bpmnElement") == key {
        guard bounds_node(host).bind(@di.read_bounds) is Some(bounds) &&
          host.id() is Some(host_id) else {
          raise fail(
            "invalid-geometry",
            "Missing activity shape ID or bounds",
            id=key,
          )
        }
        choreography_bands(
          doc,
          plane,
          host_id,
          bounds,
          parties,
          used,
          request.map(x => x != ""),
          response.map(x => x != ""),
        )
      }
    }
  }
}

///|
fn choreography_deletion(
  doc : Document,
  removed : Map[Int32, Bool],
  refs : Array[@model.Reference],
) -> Unit raise Failure {
  for r in refs {
    if !is_a(doc, r.owner, "ChoreographyActivity") ||
      !["participantRef", "initiatingParticipantRef", "messageFlowRef"].contains(
        r.property,
      ) {
      continue
    }
    if r.target is Some(target) {
      if !removed.contains(r.owner.index) && removed.contains(target.index) {
        raise fail(
          "invalid-delete",
          "Reassign the choreography activity before deleting its participant or flow",
          id=id(r.owner),
        )
      }
      if removed.contains(r.owner.index) &&
        r.property == "messageFlowRef" &&
        kind(target, "MessageFlow") &&
        !refs.any(other => {
          !removed.contains(other.owner.index) &&
          other.target.map(t => t.index) == Some(target.index)
        }) {
        removed[target.index] = true
      }
    }
  }
}
