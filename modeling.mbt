///|
pub(all) enum Command {
  Create(
    parent~ : String,
    type_name~ : String,
    id~ : String,
    name~ : String,
    x~ : Double,
    y~ : Double,
    attached_to~ : String?,
  )
  Delete(String)
  Move(id~ : String, x~ : Double, y~ : Double)
  Resize(id~ : String, width~ : Double, height~ : Double)
  Connect(id~ : String, source~ : String, target~ : String, type_name~ : String)
  Reconnect(id~ : String, source~ : String, target~ : String)
  SetName(String, String)
  SetProperty(id~ : String, property~ : String, value~ : String)
  RenameId(String, String)
  ApplyTemplate(id~ : String, template~ : Json, previous~ : Json?)
}

///|
pub struct Editor {
  priv mut current : Document
  priv past : Array[Document]
  priv future : Array[Document]
}

///|
pub fn Editor::new(document : Document) -> Editor raise Failure {
  { current: document.copy(), past: [], future: [], }
}

///|
pub fn Editor::document(self : Editor) -> Document raise Failure {
  self.current.copy()
}

///|
pub fn Editor::can_undo(self : Editor) -> Bool {
  !self.past.is_empty()
}

///|
pub fn Editor::can_redo(self : Editor) -> Bool {
  !self.future.is_empty()
}

///|
pub fn Editor::undo(self : Editor) -> Bool {
  guard self.past.pop() is Some(previous) else { return false }
  self.future.push(self.current)
  self.current = previous
  true
}

///|
pub fn Editor::redo(self : Editor) -> Bool {
  guard self.future.pop() is Some(next) else { return false }
  self.past.push(self.current)
  self.current = next
  true
}

///|
fn required(doc : Document, id : String) -> @model.Entry raise Failure {
  if doc.diagnostics.any(fn(issue) {
      issue.code == "duplicate-id" && issue.element_id == Some(id)
    }) {
    raise fail("duplicate-id", "The addressed BPMN ID is ambiguous", id~)
  }
  match doc.lookup(id) {
    Some(entry) => entry
    None => raise fail("unknown-element", "Unknown BPMN element", id~)
  }
}

///|
fn available(doc : Document, id : String) -> Unit raise Failure {
  if !@model.valid_id(id) || doc.ids.contains(id) {
    raise fail("invalid-id", "Expected a new valid BPMN ID", id~)
  }
}

///|
fn finite(value : Double) -> Bool {
  !value.is_nan() && !value.is_inf() && value.abs() <= 1.0e9
}

///|
fn validate_extent(
  x : Double,
  y : Double,
  width : Double,
  height : Double,
  id : String,
) -> Unit raise Failure {
  if !finite(x) ||
    !finite(y) ||
    !finite(width) ||
    !finite(height) ||
    width < 16 ||
    height < 16 ||
    !finite(x + width) ||
    !finite(y + height) {
    raise fail(
      "invalid-geometry",
      "Expected finite coordinates and dimensions of at least 16",
      id~,
    )
  }
}

///|
fn planes(doc : Document) -> Array[@model.Entry] {
  doc.entries.filter(fn(e) { e.kind == "bpmndi:BPMNPlane" })
}

///|
fn diagram_plane(
  doc : Document,
  requested : String?,
) -> @model.Entry raise Failure {
  let result = planes(doc)
    .iter()
    .find_first(fn(e) {
      requested is None || doc.parent(e).bind(fn(d) { d.id() }) == requested
    })
  match result {
    Some(plane) => plane
    None =>
      raise fail(
        "missing-plane",
        "A diagram plane is required for the edit",
        id?=requested,
      )
  }
}

///|
fn diagram_element(
  doc : Document,
  plane : @model.Entry,
  id : String,
) -> @model.Entry? {
  doc
  .children(plane)
  .iter()
  .find_first(fn(e) { node_ref(doc, e, "bpmnElement") == id })
}

///|
fn bounds_node(entry : @model.Entry) -> @tree.Element? {
  own_child(entry.node, @model.dc, "Bounds")
}

///|
fn diagram_bounds(doc : Document, plane : @model.Entry, id : String) -> Bounds? {
  diagram_element(doc, plane, id).bind(bounds_node).bind(read_bounds)
}

///|
fn remove_children(
  node : @tree.Element,
  predicate : (@tree.Element) -> Bool,
) -> Unit {
  for i = node.content.length() - 1; i >= 0; i = i - 1 {
    if node.content[i] is @tree.Child(child) && predicate(child) {
      ignore(node.content.remove(i))
    }
  }
}

///|
fn reset_route(
  doc : Document,
  plane : @model.Entry,
  edge : @tree.Element,
  source : String,
  target : String,
  message : Bool,
) -> Unit raise Failure {
  guard diagram_bounds(doc, plane, source) is Some(a) &&
    diagram_bounds(doc, plane, target) is Some(b) else {
    raise fail(
      "missing-shape",
      "Both connection endpoints require visible shapes",
      id=edge.get("bpmnElement").unwrap_or(""),
    )
  }
  remove_children(edge, fn(e) {
    e.uri == @model.di && e.name_part == "waypoint"
  })
  // DI places waypoints before the optional label. Keep authored extension and
  // label nodes exactly where they were relative to each other.
  let temp = diagram_node("BPMNEdge")
  write_route(temp, a, b, message)
  let insertion = edge.content
    .search_by(fn(item) {
      match item {
        @tree.Child(e) => e.uri == @model.bpmndi && e.name_part == "BPMNLabel"
        _ => false
      }
    })
    .unwrap_or(edge.content.length())
  for i, item in temp.content {
    edge.content.insert(insertion + i, item)
  }
}

///|
fn descendant(
  doc : Document,
  entry : @model.Entry,
  scope : @model.Entry,
) -> Bool {
  let mut cursor = Some(entry)
  while cursor is Some(e) {
    if e.index == scope.index {
      return true
    }
    cursor = doc.parent(e)
  }
  false
}

///|
fn in_plane(doc : Document, plane : @model.Entry, entry : @model.Entry) -> Bool {
  guard doc.resolve(plane, attr(plane, "bpmnElement")) is Some(root) else {
    return false
  }
  descendant(doc, entry, root) ||
  (
    kind(root, "Collaboration") &&
    children_of(doc, root, "Participant").any(fn(pool) {
      doc
      .resolve(pool, attr(pool, "processRef"))
      .map(fn(p) { descendant(doc, entry, p) })
      .unwrap_or(false)
    })
  )
}

///|
fn encloses(outer : Bounds, inner : Bounds) -> Bool {
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height
}

///|
fn nearby_container(
  doc : Document,
  plane : @model.Entry,
  entry : @model.Entry,
) -> Bounds? {
  let mut cursor = doc.parent(entry)
  while cursor is Some(parent) {
    if (kind(parent, "Lane") || is_a(doc, parent, "SubProcess")) &&
      diagram_bounds(doc, plane, id(parent)) is Some(bounds) {
      return Some(bounds)
    }
    if kind(parent, "Process") {
      for participant in doc.entries {
        if kind(participant, "Participant") &&
          node_ref(doc, participant, "processRef") == id(parent) &&
          diagram_bounds(doc, plane, id(participant)) is Some(bounds) {
          return Some(bounds)
        }
      }
      return None
    }
    cursor = doc.parent(parent)
  }
  None
}

///|
fn lane_container(
  doc : Document,
  plane : @model.Entry,
  entry : @model.Entry,
) -> Bounds? {
  for r in doc.references() {
    if r.property == "flowNodeRef" &&
      r.target.map(fn(e) { e.index }) == Some(entry.index) &&
      diagram_bounds(doc, plane, id(r.owner)) is Some(bounds) {
      return Some(bounds)
    }
  }
  None
}

///|
fn dock(boundary : Bounds, host : Bounds, x : Double, y : Double) -> Bounds {
  let cx = x + boundary.width / 2.0
  let cy = y + boundary.height / 2.0
  let left = host.x
  let right = host.x + host.width
  let top = host.y
  let bottom = host.y + host.height
  let horizontal = @cmp.maximum(left + 8.0, @cmp.minimum(right - 8.0, cx))
  let vertical = @cmp.maximum(top + 8.0, @cmp.minimum(bottom - 8.0, cy))
  let points : Array[Point] = [
    { x: horizontal, y: top, },
    { x: right, y: vertical, },
    { x: horizontal, y: bottom, },
    { x: left, y: vertical, },
  ]
  let distance = fn(p : Point) {
    (p.x - cx) * (p.x - cx) + (p.y - cy) * (p.y - cy)
  }
  let mut best = points[0]
  for p in points {
    if distance(p) < distance(best) {
      best = p
    }
  }
  {
    ..boundary,
    x: best.x - boundary.width / 2.0,
    y: best.y - boundary.height / 2.0,
  }
}

///|
fn insert_semantic_node(
  doc : Document,
  owner : @model.Entry,
  node : @tree.Element,
  role : String,
) -> Unit {
  let content = owner.node.content
  let index = content
    .search_by(fn(item) {
      match item {
        @tree.Child(child) if child.uri == @model.bpmn => {
          let child_type = doc.registry.type_for(child.uri, child.name_part)
          let artifact = doc.registry.is_a(child_type, "bpmn:Artifact")
          match role {
            "participant" =>
              artifact ||
              child_type == "bpmn:MessageFlow" ||
              child_type == "bpmn:Conversation"
            "messageFlow" | "flowElement" => artifact
            _ => false
          }
        }
        _ => false
      }
    })
    .unwrap_or(content.length())
  content.insert(index, @tree.Child(node))
}

///|
fn create(
  doc : Document,
  plane : @model.Entry,
  parent_id : String,
  type_name : String,
  node_id : String,
  name : String,
  x : Double,
  y : Double,
  attached_to : String?,
) -> Unit raise Failure {
  available(doc, node_id)
  let parent = required(doc, parent_id)
  guard doc.registry.type_by_name("bpmn:" + type_name) is Some(schema) else {
    raise fail(
      "unsupported-type",
      "Unsupported BPMN type " + type_name,
      id=node_id,
    )
  }
  let supported = [
    "StartEvent", "EndEvent", "IntermediateCatchEvent", "IntermediateThrowEvent",
    "BoundaryEvent", "Task", "UserTask", "ServiceTask", "ManualTask", "ScriptTask",
    "BusinessRuleTask", "SendTask", "ReceiveTask", "ExclusiveGateway", "ParallelGateway",
    "InclusiveGateway", "EventBasedGateway", "SubProcess", "CallActivity", "TextAnnotation",
    "DataObjectReference", "DataStoreReference", "Participant", "Lane",
  ]
  if !supported.contains(type_name) {
    raise fail(
      "unsupported-type",
      "This BPMN type cannot be created",
      id=node_id,
    )
  }
  let pool = type_name == "Participant"
  let lane = type_name == "Lane"
  let allowed = if pool {
    kind(parent, "Collaboration")
  } else if lane {
    is_a(doc, parent, "FlowElementsContainer")
  } else {
    is_a(doc, parent, "FlowElementsContainer") ||
    (type_name == "TextAnnotation" && kind(parent, "Collaboration"))
  }
  if !allowed || !in_plane(doc, plane, parent) {
    raise fail(
      "invalid-containment",
      "The selected container cannot contain this element in the diagram",
      id=parent_id,
    )
  }
  let node = model_node(schema.tag)
  node.set("id", node_id)
  if name != "" {
    if type_name == "TextAnnotation" {
      let text = model_node("text")
      text.set_text(name)
      node.append(text)
    } else {
      node.set("name", name)
    }
  }
  let (width, height) = if type_name == "SubProcess" || pool {
    (300.0, 210.0)
  } else if lane {
    (300.0, 140.0)
  } else if type_name.has_suffix("Event") {
    (36.0, 36.0)
  } else if type_name.has_suffix("Gateway") {
    (54.0, 54.0)
  } else {
    (120.0, 76.0)
  }
  validate_extent(x, y, width, height, node_id)
  let mut bounds = { x, y, width, height, }
  if type_name == "BoundaryEvent" {
    guard attached_to is Some(host_id) &&
      doc.lookup(host_id) is Some(host) &&
      is_a(doc, host, "Activity") &&
      host.parent == Some(parent.index) &&
      diagram_bounds(doc, plane, host_id) is Some(host_bounds) else {
      raise fail(
        "invalid-attachment",
        "Boundary events require a visible activity in the same scope",
        id=node_id,
      )
    }
    node.set("attachedToRef", host_id)
    bounds = dock(bounds, host_bounds, x, y)
  } else {
    if attached_to is Some(_) {
      raise fail(
        "invalid-attachment",
        "Only boundary events can attach to activities",
        id=node_id,
      )
    }
    let limit = first_some(
      diagram_bounds(doc, plane, parent_id),
      nearby_container(doc, plane, parent),
    )
    if limit is Some(limit) && !encloses(limit, bounds) {
      raise fail(
        "outside-container",
        "Shape must fit inside its container",
        id=node_id,
      )
    }
  }
  let used = Map([])
  used[node_id] = true
  if lane {
    if own_child(parent.node, @model.bpmn, "laneSet") is Some(lane_set) {
      lane_set.append(node)
    } else {
      let lane_set = model_node("laneSet")
      lane_set.set("id", fresh_id(doc, used, parent_id + "_lanes"))
      lane_set.append(node)
      let index = parent.node.content
        .search_by(fn(content) {
          match content {
            @tree.Child(child) =>
              doc.registry.is_a(
                doc.registry.type_for(child.uri, child.name_part),
                "bpmn:FlowElement",
              )
            _ => false
          }
        })
        .unwrap_or(parent.node.content.length())
      parent.node.content.insert(index, @tree.Child(lane_set))
    }
  } else {
    let role = if pool {
      "participant"
    } else if type_name == "TextAnnotation" {
      "artifact"
    } else {
      "flowElement"
    }
    insert_semantic_node(doc, parent, node, role)
  }
  let shape = make_shape(
    node_id,
    fresh_id(doc, used, node_id + "_di"),
    bounds,
    type_name == "SubProcess",
  )
  if pool || lane {
    shape.set("isHorizontal", "true")
  }
  if type_name == "ExclusiveGateway" {
    shape.set("isMarkerVisible", "true")
  }
  plane.node.append(shape)
}

///|
fn connection_scope(doc : Document, entry : @model.Entry) -> @model.Entry? {
  let mut cursor = Some(entry)
  while cursor is Some(e) {
    if kind(e, "Process") || kind(e, "Participant") {
      if kind(e, "Participant") {
        return Some(doc.resolve(e, attr(e, "processRef")).unwrap_or(e))
      }
      return Some(e)
    }
    cursor = doc.parent(e)
  }
  None
}

///|
fn validate_connection(
  doc : Document,
  plane : @model.Entry,
  type_name : String,
  source : @model.Entry,
  target : @model.Entry,
) -> @model.Entry raise Failure {
  if type_name == "SequenceFlow" {
    guard source.parent == target.parent &&
      doc.parent(source) is Some(parent) &&
      is_a(doc, parent, "FlowElementsContainer") &&
      is_a(doc, source, "FlowNode") &&
      is_a(doc, target, "FlowNode") &&
      !kind(source, "EndEvent") &&
      !kind(target, "StartEvent") &&
      !kind(target, "BoundaryEvent") &&
      !is_true(doc, source, "triggeredByEvent") &&
      !is_true(doc, target, "triggeredByEvent") else {
      raise fail(
        "invalid-connection", "Sequence flows require compatible nodes in the same process scope",
      )
    }
    return parent
  }
  if type_name == "MessageFlow" {
    guard doc.resolve(plane, attr(plane, "bpmnElement")) is Some(collaboration) &&
      kind(collaboration, "Collaboration") &&
      (
        kind(source, "Participant") ||
        is_a(doc, source, "Activity") ||
        is_a(doc, source, "Event")
      ) &&
      (
        kind(target, "Participant") ||
        is_a(doc, target, "Activity") ||
        is_a(doc, target, "Event")
      ) &&
      connection_scope(doc, source) is Some(from) &&
      connection_scope(doc, target) is Some(to) &&
      from.index != to.index &&
      in_plane(doc, plane, source) &&
      in_plane(doc, plane, target) else {
      raise fail(
        "invalid-connection", "Message flows require endpoints in distinct participants",
      )
    }
    return collaboration
  }
  if type_name == "Association" {
    guard source.index != target.index &&
      in_plane(doc, plane, source) &&
      in_plane(doc, plane, target) else {
      raise fail(
        "invalid-connection", "Associations require two distinct elements on the same diagram",
      )
    }
    let mut cursor = doc.parent(source)
    while cursor is Some(parent) {
      if (
          is_a(doc, parent, "FlowElementsContainer") ||
          kind(parent, "Collaboration")
        ) &&
        descendant(doc, target, parent) {
        return parent
      }
      cursor = doc.parent(parent)
    }
    if doc.resolve(plane, attr(plane, "bpmnElement")) is Some(root) &&
      kind(root, "Collaboration") {
      return root
    }
  }
  raise fail("invalid-connection", "Unsupported connection or containment")
}

///|
fn modify_flow_ref(
  doc : Document,
  node : @model.Entry,
  property : String,
  flow_id : String,
  add : Bool,
) -> Unit {
  remove_children(node.node, fn(child) {
    child.uri == @model.bpmn &&
    child.name_part == property &&
    doc.resolve(node, child.text().trim().to_owned()).map(id) == Some(flow_id)
  })
  if add {
    let reference = model_node(property)
    reference.set_text(flow_id)
    let index = node.node.content
      .search_by(fn(item) {
        match item {
          @tree.Child(child) if child.uri == @model.bpmn =>
            !["documentation", "extensionElements", "incoming"].contains(
              child.name_part,
            ) &&
            (property == "incoming" || child.name_part != "outgoing")
          _ => false
        }
      })
      .unwrap_or(node.node.content.length())
    node.node.content.insert(index, @tree.Child(reference))
  }
}

///|
fn connect(
  doc : Document,
  plane : @model.Entry,
  flow_id : String,
  source_id : String,
  target_id : String,
  type_name : String,
  previous : @model.Entry?,
) -> Unit raise Failure {
  let source = required(doc, source_id)
  let target = required(doc, target_id)
  let owner = validate_connection(doc, plane, type_name, source, target)
  let semantic = match previous {
    Some(entry) => {
      if entry.parent != Some(owner.index) {
        raise fail(
          "invalid-containment",
          "Reconnecting cannot move an edge into a different scope",
          id=flow_id,
        )
      }
      entry.node
    }
    None => {
      available(doc, flow_id)
      let schema = doc.registry.type_by_name("bpmn:" + type_name).unwrap()
      let node = model_node(schema.tag)
      node.set("id", flow_id)
      node
    }
  }
  let di_entries = if previous is Some(_) {
    planes(doc).filter_map(fn(p) {
      diagram_element(doc, p, flow_id).map(fn(e) { (p, e.node) })
    })
  } else {
    []
  }
  if di_entries.is_empty() {
    let edge = diagram_node("BPMNEdge")
    let used = Map([])
    used[flow_id] = true
    edge.set("id", fresh_id(doc, used, flow_id + "_di"))
    edge.set("bpmnElement", flow_id)
    di_entries.push((plane, edge))
    plane.node.append(edge)
  }
  for pair in di_entries {
    let (p, edge) = pair
    reset_route(doc, p, edge, source_id, target_id, type_name == "MessageFlow")
  }
  if type_name == "SequenceFlow" {
    if previous is Some(old) {
      let from = node_ref(doc, old, "sourceRef")
      let to = node_ref(doc, old, "targetRef")
      if doc.lookup(from) is Some(e) && from != source_id {
        modify_flow_ref(doc, e, "outgoing", flow_id, false)
        if node_ref(doc, e, "default") == flow_id {
          e.node.unset("default")
        }
      }
      if doc.lookup(to) is Some(e) && to != target_id {
        modify_flow_ref(doc, e, "incoming", flow_id, false)
      }
    }
    modify_flow_ref(doc, source, "outgoing", flow_id, true)
    modify_flow_ref(doc, target, "incoming", flow_id, true)
  }
  semantic.set("sourceRef", source_id)
  semantic.set("targetRef", target_id)
  if previous is None {
    let role = if type_name == "SequenceFlow" {
      "flowElement"
    } else if type_name == "MessageFlow" {
      "messageFlow"
    } else {
      "artifact"
    }
    insert_semantic_node(doc, owner, semantic, role)
  }
}

///|
fn inside_lane_member(
  doc : Document,
  child : @model.Entry,
  members : Map[Int32, Bool],
) -> Bool {
  let mut cursor = Some(child)
  while cursor is Some(entry) {
    if members.contains(entry.index) {
      return true
    }
    cursor = doc.parent(entry)
  }
  false
}

///|
fn move_shapes(
  doc : Document,
  plane : @model.Entry,
  id : String,
  x : Double?,
  y : Double?,
  width : Double?,
  height : Double?,
) -> Unit raise Failure {
  let entry = required(doc, id)
  guard diagram_element(doc, plane, id).bind(bounds_node) is Some(node) &&
    read_bounds(node) is Some(old) else {
    raise fail(
      "missing-shape",
      "The element has no valid shape on this diagram",
      id~,
    )
  }
  let mut next = {
    x: x.unwrap_or(old.x),
    y: y.unwrap_or(old.y),
    width: width.unwrap_or(old.width),
    height: height.unwrap_or(old.height),
  }
  validate_extent(next.x, next.y, next.width, next.height, id)
  if kind(entry, "BoundaryEvent") {
    guard diagram_bounds(doc, plane, node_ref(doc, entry, "attachedToRef"))
      is Some(host) else {
      raise fail("invalid-attachment", "Boundary event host is missing", id~)
    }
    next = dock(next, host, next.x, next.y)
  } else if first_some(
      lane_container(doc, plane, entry),
      nearby_container(doc, plane, entry),
    )
    is Some(container) &&
    !encloses(container, next) {
    raise fail("outside-container", "Shape must fit inside its container", id~)
  }
  let moved : Map[String, Bounds] = Map([])
  moved[id] = next
  let dx = next.x - old.x
  let dy = next.y - old.y
  let pool_process = if kind(entry, "Participant") {
    doc.resolve(entry, attr(entry, "processRef"))
  } else {
    None
  }
  let members : Map[Int32, Bool] = Map([])
  if kind(entry, "Lane") {
    for r in doc.references() {
      if r.property == "flowNodeRef" &&
        descendant(doc, r.owner, entry) &&
        r.target is Some(lane_member) {
        members[lane_member.index] = true
      }
    }
  }
  for child in doc.entries {
    if child.index == entry.index || !drawable(doc, child) || is_edge(child) {
      continue
    }
    if (
        descendant(doc, child, entry) ||
        pool_process.map(fn(p) { descendant(doc, child, p) }).unwrap_or(false) ||
        (!members.is_empty() && inside_lane_member(doc, child, members))
      ) &&
      diagram_bounds(doc, plane, self_id(child)) is Some(b) {
      let translated = { ..b, x: b.x + dx, y: b.y + dy, }
      if !encloses(next, translated) {
        raise fail(
          "outside-container",
          "Resizing would leave a child outside its container",
          id=self_id(child),
        )
      }
      moved[self_id(child)] = translated
    }
  }
  for boundary in doc.entries {
    if !kind(boundary, "BoundaryEvent") || boundary.index == entry.index {
      continue
    }
    let attachment = node_ref(doc, boundary, "attachedToRef")
    if moved.get(attachment) is Some(host) &&
      diagram_bounds(doc, plane, self_id(boundary)) is Some(b) &&
      diagram_bounds(doc, plane, attachment) is Some(original) {
      moved[self_id(boundary)] = dock(
        b,
        host,
        b.x + host.x - original.x,
        b.y + host.y - original.y,
      )
    }
  }
  for entry_id, bounds in moved {
    guard diagram_element(doc, plane, entry_id) is Some(shape) &&
      bounds_node(shape) is Some(box) &&
      read_bounds(box) is Some(before) else {
      continue
    }
    set_bounds(box, bounds)
    if own_child(shape.node, @model.bpmndi, "BPMNLabel").bind(fn(n) {
        own_child(n, @model.dc, "Bounds")
      })
      is Some(label) &&
      read_bounds(label) is Some(b) {
      set_bounds(label, {
        ..b,
        x: b.x + bounds.x - before.x,
        y: b.y + bounds.y - before.y,
      })
    }
  }
  for edge in doc.entries {
    if !is_edge(edge) {
      continue
    }
    let source = node_ref(doc, edge, "sourceRef")
    let target = node_ref(doc, edge, "targetRef")
    if (moved.contains(source) || moved.contains(target)) &&
      diagram_element(doc, plane, self_id(edge)) is Some(geometry) {
      reset_route(
        doc,
        plane,
        geometry.node,
        source,
        target,
        kind(edge, "MessageFlow"),
      )
    }
  }
}

///|
fn self_id(entry : @model.Entry) -> String {
  id(entry)
}

///|
fn delete(doc : Document, element_id : String) -> Unit raise Failure {
  let selected = required(doc, element_id)
  if selected.index == 0 ||
    geometry_entry(selected) ||
    kind(selected, "Process") ||
    kind(selected, "Collaboration") {
    raise fail(
      "invalid-delete",
      "Choose a non-root BPMN element",
      id=element_id,
    )
  }
  let removed : Map[Int32, Bool] = Map([])
  removed[selected.index] = true
  let references = doc.references()
  // Close over contained elements, dependent edges, boundary events and DI.
  let mut growing = true
  while growing {
    let size = removed.length()
    for e in doc.entries {
      if e.parent.map(fn(p) { removed.contains(p) }).unwrap_or(false) {
        removed[e.index] = true
      }
    }
    for r in references {
      if r.target is Some(target) &&
        removed.contains(target.index) &&
        (
          (
            (
              is_edge(r.owner) ||
              kind(r.owner, "DataInputAssociation") ||
              kind(r.owner, "DataOutputAssociation")
            ) &&
            ["sourceRef", "targetRef"].contains(r.property)
          ) ||
          (r.property == "attachedToRef" && kind(r.owner, "BoundaryEvent")) ||
          (r.property == "bpmnElement" && geometry_entry(r.owner))
        ) {
        removed[r.owner.index] = true
      }
    }
    growing = removed.length() != size
  }
  for r in references {
    if removed.contains(r.owner.index) ||
      !r.target.map(fn(t) { removed.contains(t.index) }).unwrap_or(false) {
      continue
    }
    @model.remove_reference(doc, r)
  }
  for owner in doc.entries {
    if removed.contains(owner.index) {
      continue
    }
    let children = doc.children(owner)
    for child in children.rev() {
      if removed.contains(child.index) {
        remove_children(owner.node, fn(node) {
          physical_equal(node.content, child.node.content)
        })
      }
    }
  }
}

///|
fn set_name(entry : @model.Entry, name : String) -> Unit {
  if kind(entry, "TextAnnotation") {
    let text = match own_child(entry.node, @model.bpmn, "text") {
      Some(text) => text
      None => {
        let text = model_node("text")
        entry.node.append(text)
        text
      }
    }
    text.set_text(name)
  } else {
    entry.node.set("name", name)
  }
}

///|
pub fn Editor::apply(
  self : Editor,
  command : Command,
  diagram_id? : String,
) -> Array[Diagnostic] raise Failure {
  let mut candidate = self.current.copy()
  let mut diagnostics = []
  let geometry = match command {
    Create(..) | Move(..) | Resize(..) | Connect(..) | Reconnect(..) => true
    _ => false
  }
  if geometry && diagrams(candidate).is_empty() {
    let (laid_out, warnings) = layout(candidate)
    candidate = laid_out
    diagnostics = warnings
  }
  match command {
    Create(parent~, type_name~, id~, name~, x~, y~, attached_to~) =>
      create(
        candidate,
        diagram_plane(candidate, diagram_id),
        parent,
        type_name,
        id,
        name,
        x,
        y,
        attached_to,
      )
    Delete(id) => delete(candidate, id)
    Move(id~, x~, y~) =>
      move_shapes(
        candidate,
        diagram_plane(candidate, diagram_id),
        id,
        Some(x),
        Some(y),
        None,
        None,
      )
    Resize(id~, width~, height~) =>
      move_shapes(
        candidate,
        diagram_plane(candidate, diagram_id),
        id,
        None,
        None,
        Some(width),
        Some(height),
      )
    Connect(id~, source~, target~, type_name~) =>
      connect(
        candidate,
        diagram_plane(candidate, diagram_id),
        id,
        source,
        target,
        type_name,
        None,
      )
    Reconnect(id~, source~, target~) => {
      let entry = required(candidate, id)
      connect(
        candidate,
        diagram_plane(candidate, diagram_id),
        id,
        source,
        target,
        @schema.name_part(entry.kind),
        Some(entry),
      )
    }
    SetName(id, name) => set_name(required(candidate, id), name)
    RenameId(before, after) => candidate.rename_id(before, after)
    SetProperty(id~, property~, value~) =>
      set_property(candidate, required(candidate, id), property, value)
    ApplyTemplate(id~, template~, previous~) =>
      apply_template(candidate, required(candidate, id), template, previous)
  }
  candidate.reindex()
  ignore(stringify(candidate))
  self.past.push(self.current)
  self.future.clear()
  self.current = candidate
  diagnostics.append(candidate.diagnostics)
  diagnostics
}
