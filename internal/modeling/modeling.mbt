///|
using @di {
  type Bounds,
  type Point,
  diagram_node,
  fresh_id,
  geometry_entry,
  make_shape,
  read_bounds,
  set_bounds,
  waypoint,
}

///|
using @graph {drawable, is_edge}

///|
using @model_ops {
  attr,
  children_of,
  fail,
  first_some,
  id,
  is_a,
  is_true,
  kind,
  model_node,
  node_ref,
  own_child,
  remove_children,
  required,
}

///|
using @model {type Document, type Failure}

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
pub fn diagram_plane(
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
fn route_shape(
  doc : Document,
  plane : @model.Entry,
  target : String,
  explicit : String?,
  context : @model.Entry?,
  docking : Point?,
  originals : Map[Int32, Bounds],
) -> @model.Entry? {
  if target == "" {
    return None
  }
  fn matches(shape : @model.Entry) -> Bool {
    doc.is_a(shape, "bpmndi:BPMNShape") &&
    shape.parent == Some(plane.index) &&
    node_ref(doc, shape, "bpmnElement") == target
  }
  if context is Some(owner) &&
    explicit is Some(value) &&
    doc.resolve(owner, value) is Some(shape) &&
    matches(shape) &&
    bounds_node(shape).bind(read_bounds) is Some(_) {
    return Some(shape)
  }
  let mut best = None
  let mut best_distance = 0.0
  for shape in doc.children(plane) {
    if matches(shape) && bounds_node(shape).bind(read_bounds) is Some(current) {
      guard docking is Some(p) else { return Some(shape) }
      let b = originals.get(shape.index).unwrap_or(current)
      let dx = @cmp.maximum(0.0, @cmp.maximum(b.x - p.x, p.x - b.x - b.width))
      let dy = @cmp.maximum(0.0, @cmp.maximum(b.y - p.y, p.y - b.y - b.height))
      let distance = dx * dx + dy * dy
      if best is None || distance < best_distance {
        best = Some(shape)
        best_distance = distance
      }
    }
  }
  best
}

///|
fn route_shapes(
  doc : Document,
  plane : @model.Entry,
  edge : @tree.Element,
  source : String,
  target : String,
  context : @model.Entry?,
  originals : Map[Int32, Bounds],
) -> (@model.Entry?, @model.Entry?) {
  let points = edge.children().filter_map(waypoint)
  (
    route_shape(
      doc,
      plane,
      source,
      edge.get("sourceElement"),
      context,
      points.get(0),
      originals,
    ),
    route_shape(
      doc,
      plane,
      target,
      edge.get("targetElement"),
      context,
      points.last(),
      originals,
    ),
  )
}

///|
fn repair_di_ref(
  doc : Document,
  edge : @model.Entry,
  property : String,
  shape : @model.Entry,
) -> Unit {
  if edge.node.get(property) is Some(value) &&
    !doc
    .resolve(edge, value)
    .map(fn(entry) { entry.index == shape.index })
    .unwrap_or(false) {
    if shape.id() is Some(key) &&
      doc
      .resolve(edge, key)
      .map(fn(entry) { entry.index == shape.index })
      .unwrap_or(false) {
      edge.node.set(property, key)
    } else {
      edge.node.unset(property)
    }
  }
}

///|
fn reset_route(
  doc : Document,
  edge : @tree.Element,
  endpoints : (@model.Entry?, @model.Entry?),
  message : Bool,
  repair? : @model.Entry,
) -> Unit raise Failure {
  let (source, target) = endpoints
  guard source is Some(source) &&
    target is Some(target) &&
    bounds_node(source).bind(read_bounds) is Some(a) &&
    bounds_node(target).bind(read_bounds) is Some(b) else {
    raise fail(
      "missing-shape",
      "Both connection endpoints require visible shapes",
      id=edge.get("bpmnElement").unwrap_or(""),
    )
  }
  if repair is Some(entry) {
    repair_di_ref(doc, entry, "sourceElement", source)
    repair_di_ref(doc, entry, "targetElement", target)
  }
  @di.replace_waypoints(edge, @di.route_points(a, b, message))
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
  let value = attr(plane, "bpmnElement")
  let owner_ref = if plane.node.uri == @model.bpmndi &&
    plane.node.name_part == "BPMNPlane" {
    value.trim(chars=" \t\r\n").to_owned()
  } else {
    value
  }
  guard doc.resolve(plane, owner_ref) is Some(root) else { return false }
  let root_id = root.id()
  guard !doc.diagnostics.any(issue => {
    issue.code == "duplicate-id" && issue.element_id == root_id
  }) else {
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
fn containing_representation(
  doc : Document,
  shapes : Array[@model.Entry],
  owners : Set[Int32],
  child : Bounds,
  child_id : String,
) -> @model.Entry? raise Failure {
  let mut result = None
  let mut visible = false
  for shape in shapes {
    guard doc.resolve(shape, attr(shape, "bpmnElement")) is Some(owner) &&
      owners.contains(owner.index) &&
      bounds_node(shape).bind(read_bounds) is Some(bounds) else {
      continue
    }
    visible = true
    if encloses(bounds, child) {
      if result is Some(_) {
        raise fail(
          "ambiguous-container",
          "Multiple container representations enclose the original shape",
          id=child_id,
        )
      }
      result = Some(shape)
    }
  }
  if visible && result is None {
    raise fail(
      "outside-container",
      "The original shape is outside its container representations",
      id=child_id,
    )
  }
  result
}

///|
fn validate_addressed_containment(
  doc : Document,
  shapes : Array[@model.Entry],
  entry : @model.Entry,
  old : Bounds,
  next : Bounds,
) -> Unit raise Failure {
  fn check(owners : Set[Int32]) -> Unit raise Failure {
    if !owners.is_empty() &&
      containing_representation(doc, shapes, owners, old, id(entry))
      .bind(bounds_node)
      .bind(read_bounds)
      is Some(bounds) &&
      !encloses(bounds, next) {
      raise fail(
        "outside-container",
        "Shape must fit inside its original container representation",
        id=id(entry),
      )
    }
  }
  let mut cursor = doc.parent(entry)
  while cursor is Some(parent) {
    if kind(parent, "Lane") || is_a(doc, parent, "SubProcess") {
      check(Set([parent.index]))
    }
    if kind(parent, "Process") {
      let pools = Set([])
      for participant in doc.entries {
        if kind(participant, "Participant") &&
          doc
          .resolve(participant, attr(participant, "processRef"))
          .map(e => e.index) ==
          Some(parent.index) {
          pools.insert(participant.index)
        }
      }
      check(pools)
      break
    }
    cursor = doc.parent(parent)
  }
  let lanes = doc
    .references()
    .filter_map(r => {
      if r.property == "flowNodeRef" &&
        kind(r.owner, "Lane") &&
        r.target is Some(node) &&
        descendant(doc, entry, node) {
        Some(r.owner)
      } else {
        None
      }
    })
  let outer_lanes = Set([])
  for lane in lanes {
    if lanes.any(other => {
        other.index != lane.index && descendant(doc, other, lane)
      }) {
      outer_lanes.insert(lane.index)
    }
  }
  for lane in outer_lanes {
    check(Set([lane]))
  }
  let inner_lanes = Set([])
  for lane in lanes {
    if !outer_lanes.contains(lane.index) {
      inner_lanes.insert(lane.index)
    }
  }
  check(inner_lanes)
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
          let conversation = doc.registry.is_a(
            child_type, "bpmn:ConversationNode",
          )
          let after_conversation = [
            "conversationAssociation", "participantAssociation", "messageFlowAssociation",
            "correlationKey", "choreographyRef", "conversationLink",
          ].contains(child.name_part)
          let process_tail = kind(owner, "Process") &&
            (
              doc.registry.is_a(child_type, "bpmn:ResourceRole") ||
              ["correlationSubscription", "supports"].contains(child.name_part)
            )
          match role {
            "participant" =>
              artifact ||
              child_type == "bpmn:MessageFlow" ||
              conversation ||
              after_conversation
            "messageFlow" => artifact || conversation || after_conversation
            "artifact" =>
              conversation ||
              after_conversation ||
              child.name_part == "completionCondition" ||
              process_tail
            "conversationNode" => after_conversation
            "flowElement" =>
              artifact ||
              child.name_part == "completionCondition" ||
              process_tail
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
let default_shape_width : Double = 120.0

///|
let default_shape_height : Double = 76.0

///|
pub fn create(
  doc : Document,
  plane : @model.Entry,
  parent_id : String,
  type_name : String,
  node_id : String,
  name : String,
  x : Double,
  y : Double,
  attached_to : String?,
  process_id? : String,
  data_object_id? : String,
  data_store_id? : String,
  io_set_index? : Int32,
  lane_id? : String,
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
    "DataObjectReference", "DataStoreReference", "DataInput", "DataOutput", "DataObject",
    "Participant", "Lane", "ComplexGateway", "Transaction", "AdHocSubProcess", "Group",
    "Conversation", "SubConversation", "CallConversation",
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
  let subprocess = doc.registry.is_a("bpmn:" + type_name, "bpmn:SubProcess")
  let conversation = doc.registry.is_a(
    "bpmn:" + type_name,
    "bpmn:ConversationNode",
  )
  let artifact = type_name == "TextAnnotation" || type_name == "Group"
  let visual_io = type_name == "DataInput" || type_name == "DataOutput"
  let allowed = if visual_io {
    kind(parent, "Process") || is_a(doc, parent, "SubProcess")
  } else if conversation {
    kind(parent, "Collaboration") || kind(parent, "SubConversation")
  } else if pool {
    kind(parent, "Collaboration")
  } else if lane {
    kind(parent, "Lane") || is_a(doc, parent, "FlowElementsContainer")
  } else {
    is_a(doc, parent, "FlowElementsContainer") ||
    (artifact && kind(parent, "Collaboration"))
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
    if type_name == "Group" {
      group_value(doc, node, node_id, name)
    } else if type_name == "TextAnnotation" {
      let text = model_node("text")
      text.set_text(name)
      node.append(text)
    } else {
      node.set("name", name)
    }
  }
  let (width, height) = if subprocess || pool || type_name == "Group" {
    (300.0, 210.0)
  } else if conversation {
    (56.0, 48.0)
  } else if lane {
    (300.0, 140.0)
  } else if visual_io ||
    type_name == "DataObject" ||
    data_store_id is Some(_) ||
    data_object_id is Some(_) {
    (52.0, 64.0)
  } else if type_name.has_suffix("Event") {
    (36.0, 36.0)
  } else if type_name.has_suffix("Gateway") {
    (54.0, 54.0)
  } else {
    (default_shape_width, default_shape_height)
  }
  validate_extent(x, y, width, height, node_id)
  let mut bounds : Bounds = { x, y, width, height, }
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
  if lane_id is Some(target_id) {
    assign_created_lane(
      doc, plane, parent, target_id, type_name, node_id, bounds,
    )
  }
  if process_id is Some(pid) {
    guard pool && pid != node_id else {
      raise fail(
        "invalid-pool",
        "A white-box Participant needs a distinct process ID",
        id=pid,
      )
    }
    available(doc, pid)
    let process = model_node("process")
    process.set("id", pid)
    if name != "" {
      process.set("name", name)
    }
    let root = doc.tree.root
    let index = root.content
      .search_by(item => {
        match item {
          @tree.Child(child) =>
            (child.uri == @model.bpmndi && child.name_part == "BPMNDiagram") ||
            (child.uri == @model.bpmn && child.name_part == "relationship")
          _ => false
        }
      })
      .unwrap_or(root.content.length())
    root.content.insert(index, @tree.Child(process))
    used[pid] = true
    node.set("processRef", pid)
  }
  if data_object_id is Some(object_id) {
    if type_name != "DataObjectReference" || node_id == object_id {
      raise fail(
        "invalid-data-object",
        "Expected a distinct DataObject ID",
        id=object_id,
      )
    }
    if doc.ids.contains(object_id) {
      check_data_object(doc, object_id, Some(parent.index))
    } else {
      available(doc, object_id)
      let object = model_node("dataObject")
      object.set("id", object_id)
      insert_semantic_node(doc, parent, object, "flowElement")
    }
    // The new object does not appear in doc.ids until the edit is reindexed.
    used[object_id] = true
    node.set("dataObjectRef", object_id)
  }
  if data_store_id is Some(store_id) {
    if type_name != "DataStoreReference" || node_id == store_id {
      raise fail(
        "invalid-data-store",
        "Expected a distinct DataStore ID",
        id=store_id,
      )
    }
    ensure_store(doc, store_id, name)
    used[store_id] = true
    node.set("dataStoreRef", store_id)
  }
  if visual_io {
    insert_visual_io(
      doc,
      parent,
      node,
      node_id,
      type_name == "DataInput",
      io_set_index,
    )
  } else if lane && kind(parent, "Lane") {
    if own_child(parent.node, @model.bpmn, "childLaneSet") is Some(nested) {
      nested.append(node)
    } else {
      let nested = model_node("childLaneSet")
      nested.set("id", fresh_id(doc, used, parent_id + "_lanes"))
      nested.append(node)
      parent.node.append(nested)
    }
  } else if lane {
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
    } else if artifact {
      "artifact"
    } else if conversation {
      "conversationNode"
    } else {
      "flowElement"
    }
    insert_semantic_node(doc, parent, node, role)
  }
  let shape = make_shape(
    node_id,
    fresh_id(doc, used, node_id + "_di"),
    bounds,
    subprocess,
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
  if type_name == "ConversationLink" {
    guard doc.resolve(plane, attr(plane, "bpmnElement")) is Some(collaboration) &&
      kind(collaboration, "Collaboration") &&
      source.index != target.index &&
      is_a(doc, source, "InteractionNode") &&
      is_a(doc, target, "InteractionNode") &&
      is_a(doc, source, "ConversationNode") !=
      is_a(doc, target, "ConversationNode") &&
      in_plane(doc, plane, source) &&
      in_plane(doc, plane, target) else {
      raise fail(
        "invalid-connection", "Conversation links require exactly one conversation node and another interaction node in the collaboration",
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
  for reference in doc.references_from(node) {
    if reference.descriptor.uri == @model.bpmn &&
      !reference.descriptor.attribute &&
      reference.property == property &&
      reference.target.map(id) == Some(flow_id) {
      @model.remove_reference(doc, reference)
    }
  }
  if add {
    let reference = model_node(property)
    reference.set_text(flow_id)
    let index = node.node.content
      .search_by(fn(item) {
        match item {
          @tree.Child(child) if child.uri == @model.bpmn =>
            // BaseElement and FlowElement children precede FlowNode references.
            ![
              "documentation", "extensionElements", "auditing", "monitoring", "categoryValueRef",
              "incoming",
            ].contains(child.name_part) &&
            (property == "incoming" || child.name_part != "outgoing")
          _ => false
        }
      })
      .unwrap_or(node.node.content.length())
    node.node.content.insert(index, @tree.Child(reference))
  }
}

///|
fn reroute_connection(
  doc : Document,
  plane : @model.Entry,
  flow_id : String,
  source_id : String,
  target_id : String,
  message : Bool,
  reconnect : Bool,
) -> Unit raise Failure {
  let di_entries = []
  if reconnect {
    for plane in planes(doc) {
      for edge in doc.children(plane) {
        if edge.kind == "bpmndi:BPMNEdge" &&
          node_ref(doc, edge, "bpmnElement") == flow_id {
          di_entries.push((plane, edge.node, Some(edge)))
        }
      }
    }
  }
  if di_entries.is_empty() {
    let edge = diagram_node("BPMNEdge")
    let used = Map([])
    used[flow_id] = true
    edge.set("id", fresh_id(doc, used, flow_id + "_di"))
    edge.set("bpmnElement", flow_id)
    di_entries.push((plane, edge, None))
    plane.node.append(edge)
  }
  for pair in di_entries {
    let (p, edge, context) = pair
    if doc.lookup(flow_id) is Some(semantic) &&
      kind(semantic, "ConversationLink") {
      let owner = validate_connection(
        doc,
        p,
        "ConversationLink",
        required(doc, source_id),
        required(doc, target_id),
      )
      if semantic.parent != Some(owner.index) {
        raise fail(
          "invalid-containment",
          "Conversation link DI must belong to the owning collaboration",
          id=flow_id,
        )
      }
    }
    reset_route(
      doc,
      edge,
      route_shapes(doc, p, edge, source_id, target_id, context, {}),
      message,
      repair?=context,
    )
  }
}

///|
fn flow_scope(doc : Document, entry : @model.Entry) -> Int32? {
  let mut next = doc.parent(entry)
  while next is Some(owner) {
    if is_a(doc, owner, "FlowElementsContainer") {
      return Some(owner.index)
    }
    next = doc.parent(owner)
  }
  None
}

///|
fn association_ports(
  doc : Document,
  owner : @model.Entry,
  input : Bool,
) -> Array[@model.Entry] {
  let port_type = if input { "DataInput" } else { "DataOutput" }
  if is_a(doc, owner, "Activity") {
    let ports = []
    for spec in children_of(doc, owner, "InputOutputSpecification") {
      ports.append(children_of(doc, spec, port_type))
    }
    ports
  } else {
    children_of(doc, owner, port_type)
  }
}

///|
fn detach_with_bindings(
  edge : @model.Entry,
  previous : @model.Entry,
  owner : @model.Entry,
) -> Unit {
  // Carry the inherited bindings that differ at the new parent. Descendants
  // keep their own declarations, including those on reference children.
  for prefix, uri in edge.scope {
    if owner.scope.get(prefix) != Some(uri) &&
      !edge.node.declarations.contains(prefix) {
      edge.node.declarations[prefix] = uri
    }
  }
  if !edge.scope.contains("") && owner.scope.contains("") {
    edge.node.declarations[""] = ""
  }
  remove_children(previous.node, fn(node) {
    physical_equal(node.content, edge.node.content)
  })
}

///|
fn reparent_association(
  doc : Document,
  edge : @model.Entry,
  previous : @model.Entry,
  owner : @model.Entry,
  port_ref : @model.Entry,
  input : Bool,
) -> Unit raise Failure {
  let ports = association_ports(doc, owner, input)
  guard ports is [port] &&
    port.id() is Some(port_id) &&
    required(doc, port_id).index == port.index else {
    raise fail(
      "invalid-data-port",
      "The new owner requires one compatible authored data port",
      id=id(edge),
    )
  }
  for reference in doc.references() {
    if reference.location.index != port_ref.index &&
      descendant(doc, reference.owner, edge) &&
      reference.target is Some(target) &&
      descendant(doc, target, previous) &&
      !descendant(doc, target, edge) {
      raise fail(
        "invalid-data-port",
        "Reparenting would invalidate a retained reference to the previous owner",
        id=id(edge),
      )
    }
  }
  detach_with_bindings(edge, previous, owner)
  insert_io(
    owner.node,
    edge.node,
    if input {
      "dataInputAssociation"
    } else {
      "dataOutputAssociation"
    },
  )
  port_ref.node.set_text(port_id)
}

///|
fn source_occurrence(
  doc : Document,
  edge : @model.Entry,
  occurrence : Int32,
) -> @model.Entry raise Failure {
  let sources = @graph.reference_children(doc, edge, "sourceRef")
  guard sources.get(occurrence) is Some(child) else {
    raise fail(
      "invalid-source-occurrence",
      "Unknown sourceRef occurrence",
      id=id(edge),
    )
  }
  child
}

///|
fn validate_output_port(
  doc : Document,
  edge : @model.Entry,
  owner : @model.Entry,
  port : @model.Entry,
) -> Unit raise Failure {
  if !association_ports(doc, owner, false).any(candidate => {
      candidate.index == port.index
    }) {
    raise fail(
      "invalid-data-port",
      "The source must be an output port of the association owner",
      id=id(edge),
    )
  }
}

///|
fn update_source_reference(
  doc : Document,
  child : @model.Entry,
  target : @model.Entry,
) -> Unit {
  let authored = child.node.text()
  let token = authored.trim().to_owned()
  let replacement = if token.split_once(":") is Some((prefix, _)) {
    let qualified = prefix.to_owned() + ":" + id(target)
    if doc.resolve(child, qualified).map(e => e.index) == Some(target.index) {
      qualified
    } else {
      id(target)
    }
  } else {
    id(target)
  }
  if token != replacement {
    let chars = authored.to_array()
    let left = chars.length() -
      authored.trim_start().to_owned().to_array().length()
    let right = authored.trim_end().to_owned().to_array().length().max(left)
    child.node.set_text(
      String::from_array(chars[:left]) +
      replacement +
      String::from_array(chars[right:]),
    )
  }
}

///|
fn reroute_input_data(
  doc : Document,
  edge : @model.Entry,
  occurrence : Int32,
  source : @model.Entry,
  previous_owner : @model.Entry,
  owner : @model.Entry,
) -> Bool raise Failure {
  let sources = @graph.reference_children(doc, edge, "sourceRef")
  let selected = sources.get(occurrence).map(e => e.index)
  let reused = sources.any(child => {
    Some(child.index) != selected &&
    @graph.resolve_child_ref(doc, child).map(e => e.index) == Some(source.index)
  })
  let mut exists = false
  for p in planes(doc) {
    for geometry in doc.children(p) {
      if geometry.kind != "bpmndi:BPMNEdge" ||
        node_ref(doc, geometry, "bpmnElement") != id(edge) {
        continue
      }
      exists = true
      let mapped = @graph.input_source_occurrences(doc, edge, geometry)
      let mapping_changes = mapped.contains(occurrence)
      let old_source = mapped
        .get(0)
        .bind(index => sources.get(index))
        .bind(child => @graph.resolve_child_ref(doc, child))
      let source_changes = mapping_changes &&
        old_source.map(e => e.index) != Some(source.index)
      let affected = source_changes || owner.index != previous_owner.index
      let explicit = @graph.explicit_endpoint(doc, geometry, "sourceElement")
      if (affected && mapped.length() > 1) ||
        (
          reused &&
          (
            explicit.map(e => e.index) == Some(source.index) ||
            (source_changes && explicit is Some(_))
          )
        ) {
        raise fail(
          "ambiguous-data-source",
          "The DI edge cannot identify one sourceRef occurrence",
          id=id(edge),
        )
      }
      if affected {
        let data = if mapping_changes { Some(source) } else { old_source }
        let endpoints = route_shapes(
          doc,
          p,
          geometry.node,
          data.map(id).unwrap_or(""),
          id(owner),
          Some(geometry),
          {},
        )
        reset_route(doc, geometry.node, endpoints, false, repair=geometry)
        if source_changes &&
          geometry.node.get("sourceElement") is None &&
          (occurrence != 0 || explicit is Some(_)) {
          guard endpoints.0 is Some(shape) &&
            shape.id() is Some(key) &&
            doc.resolve(geometry, key).map(e => e.index) == Some(shape.index) else {
            raise fail(
              "ambiguous-data-source",
              "This source occurrence requires an identified DI shape",
              id=id(edge),
            )
          }
          geometry.node.set("sourceElement", key)
        }
      }
    }
  }
  exists
}

///|
pub fn set_data_source(
  doc : Document,
  edge : @model.Entry,
  occurrence : Int32,
  replacement : String,
) -> Unit raise Failure {
  guard @graph.data_association(edge) && doc.parent(edge) is Some(owner) else {
    raise fail(
      "invalid-connection",
      "The selected element must be a data association",
      id=id(edge),
    )
  }
  let child = source_occurrence(doc, edge, occurrence)
  let target = required(doc, replacement)
  if kind(edge, "DataOutputAssociation") {
    validate_output_port(doc, edge, owner, target)
  } else {
    guard is_a(doc, target, "ItemAwareElement") &&
      flow_scope(doc, owner) is Some(scope) &&
      flow_scope(doc, target) == Some(scope) else {
      raise fail(
        "invalid-containment",
        "The source must be a data element in the association's scope",
        id=id(edge),
      )
    }
    ignore(reroute_input_data(doc, edge, occurrence, target, owner, owner))
  }
  update_source_reference(doc, child, target)
}

///|
pub fn reconnect_data_association(
  doc : Document,
  plane : @model.Entry,
  edge : @model.Entry,
  source : @model.Entry,
  target : @model.Entry,
  source_occurrence? : Int32,
) -> Unit raise Failure {
  guard @graph.data_association(edge) else {
    raise fail(
      "invalid-connection",
      "The selected element must be a data association",
      id=id(edge),
    )
  }
  let input = kind(edge, "DataInputAssociation")
  if !input && source_occurrence is Some(_) {
    raise fail(
      "invalid-source-occurrence",
      "Reconnect an output association by its owner and data target",
      id=id(edge),
    )
  }
  let (data, owner) = if input { (source, target) } else { (target, source) }
  let owner_type = if input { "ThrowEvent" } else { "CatchEvent" }
  guard doc.parent(edge) is Some(previous) &&
    (is_a(doc, owner, "Activity") || is_a(doc, owner, owner_type)) &&
    is_a(doc, data, "ItemAwareElement") &&
    flow_scope(doc, previous) is Some(scope) &&
    flow_scope(doc, owner) == Some(scope) &&
    flow_scope(doc, data) == Some(scope) &&
    in_plane(doc, plane, owner) &&
    in_plane(doc, plane, data) else {
    raise fail(
      "invalid-containment",
      "Data associations require compatible endpoints in the same flow scope",
      id=id(edge),
    )
  }
  let occurrence = source_occurrence.unwrap_or(0)
  let refs = @graph.reference_children(
    doc,
    edge,
    if input {
      "sourceRef"
    } else {
      "targetRef"
    },
  )
  guard refs.get(occurrence) is Some(data_ref) else {
    raise fail(
      "invalid-source-occurrence",
      "Unknown data reference occurrence",
      id=id(edge),
    )
  }
  let already_routed = input &&
    reroute_input_data(doc, edge, occurrence, data, previous, owner)
  update_source_reference(doc, data_ref, data)
  if owner.index != previous.index {
    let owner_property = if input { "targetRef" } else { "sourceRef" }
    guard @graph.reference_child(doc, edge, owner_property) is Some(port_ref) else {
      raise fail(
        "invalid-data-port",
        "Data association is missing its owner-side reference",
        id=id(edge),
      )
    }
    reparent_association(doc, edge, previous, owner, port_ref, input)
  }
  if !already_routed {
    let visual_source = if input && occurrence != 0 {
      @graph.reference_child(doc, edge, "sourceRef")
      .bind(child => @graph.resolve_child_ref(doc, child))
      .map(id)
      .unwrap_or("")
    } else {
      id(source)
    }
    reroute_connection(
      doc,
      plane,
      id(edge),
      visual_source,
      id(target),
      false,
      true,
    )
  }
}

///|
pub fn connect(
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
  if previous is Some(edge) {
    if @graph.data_association(edge) {
      reconnect_data_association(doc, plane, edge, source, target)
      return
    }
    if !is_edge(edge) {
      raise fail(
        "unsupported-edge-edit",
        "No routing edit is defined for " + edge.kind,
        id=flow_id,
      )
    }
  }
  if previous is None &&
    (
      type_name == "DataInputAssociation" ||
      type_name == "DataOutputAssociation"
    ) {
    create_association(
      doc,
      plane,
      flow_id,
      source,
      target,
      type_name == "DataInputAssociation",
    )
    return
  }
  let owner = validate_connection(doc, plane, type_name, source, target)
  let semantic = match previous {
    Some(entry) => {
      if entry.parent != Some(owner.index) {
        guard type_name == "Association" &&
          kind(entry, "Association") &&
          doc.parent(entry) is Some(old_owner) else {
          raise fail(
            "invalid-containment",
            "Reconnecting cannot move an edge into a different scope",
            id=flow_id,
          )
        }
        detach_with_bindings(entry, old_owner, owner)
        insert_semantic_node(doc, owner, entry.node, "artifact")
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
  reroute_connection(
    doc,
    plane,
    flow_id,
    source_id,
    target_id,
    type_name == "MessageFlow",
    previous is Some(_),
  )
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
    } else if type_name == "ConversationLink" {
      "conversationLink"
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
pub fn move_shapes(
  doc : Document,
  plane : @model.Entry,
  id : String,
  x : Double?,
  y : Double?,
  width : Double?,
  height : Double?,
  translate_internal_routes~ : Bool = false,
) -> Unit raise Failure {
  let entry = required(doc, id)
  guard diagram_element(doc, plane, id) is Some(shape) else {
    raise fail(
      "missing-shape",
      "The element has no valid shape on this diagram",
      id~,
    )
  }
  move_shape(
    doc,
    plane,
    shape,
    entry,
    x,
    y,
    width,
    height,
    addressed=false,
    translate_internal_routes~,
  )
}

///|
pub fn move_di(
  doc : Document,
  address : @di.DiAddress,
  x : Double?,
  y : Double?,
  width : Double?,
  height : Double?,
  translate_internal_routes~ : Bool = false,
) -> Unit raise Failure {
  let (plane, shape) = @di.resolve_di(doc, address, "bpmndi:BPMNShape")
  let entry = required(doc, node_ref(doc, shape, "bpmnElement"))
  move_shape(
    doc,
    plane,
    shape,
    entry,
    x,
    y,
    width,
    height,
    addressed=true,
    translate_internal_routes~,
  )
}

///|
fn move_shape(
  doc : Document,
  plane : @model.Entry,
  shape : @model.Entry,
  entry : @model.Entry,
  x : Double?,
  y : Double?,
  width : Double?,
  height : Double?,
  addressed~ : Bool,
  preserve_static_children~ : Bool = false,
  translate_internal_routes~ : Bool = false,
  validated_lane_transfer~ : Bool = false,
) -> Unit raise Failure {
  let id = self_id(entry)
  guard bounds_node(shape).bind(read_bounds) is Some(old) else {
    raise fail(
      "missing-shape",
      "The element has no valid shape on this diagram",
      id~,
    )
  }
  let mut next : Bounds = {
    x: x.unwrap_or(old.x),
    y: y.unwrap_or(old.y),
    width: width.unwrap_or(old.width),
    height: height.unwrap_or(old.height),
  }
  validate_extent(next.x, next.y, next.width, next.height, id)
  let plane_members = doc.children(plane)
  let plane_shapes = plane_members.filter(e => e.kind == "bpmndi:BPMNShape")
  if kind(entry, "BoundaryEvent") {
    let host_id = node_ref(doc, entry, "attachedToRef")
    let host = if addressed {
      route_shape(
        doc,
        plane,
        host_id,
        None,
        None,
        Some({ x: old.x + old.width / 2.0, y: old.y + old.height / 2.0, }),
        Map([]),
      )
      .bind(bounds_node)
      .bind(read_bounds)
    } else {
      diagram_bounds(doc, plane, host_id)
    }
    guard host is Some(host) else {
      raise fail("invalid-attachment", "Boundary event host is missing", id~)
    }
    next = dock(next, host, next.x, next.y)
  } else if addressed {
    // Explicit transfers validate both lane paths and pool geometry before moving.
    if !validated_lane_transfer {
      validate_addressed_containment(doc, plane_shapes, entry, old, next)
    }
  } else if first_some(
      lane_container(doc, plane, entry),
      nearby_container(doc, plane, entry),
    )
    is Some(container) &&
    !encloses(container, next) {
    raise fail("outside-container", "Shape must fit inside its container", id~)
  }
  let moved : Map[Int32, Bounds] = Map([])
  moved[shape.index] = next
  fn edit_representations(child : @model.Entry) -> Array[@model.Entry] {
    if addressed {
      plane_members.filter(e => {
        e.kind == "bpmndi:BPMNShape" &&
        doc.resolve(e, attr(e, "bpmnElement")).map(target => target.index) ==
        Some(child.index)
      })
    } else {
      match diagram_element(doc, plane, self_id(child)) {
        Some(shape) => [shape]
        None => []
      }
    }
  }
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
    if child.index == entry.index ||
      (
        !drawable(doc, child) &&
        !["bpmn:DataInput", "bpmn:DataOutput", "bpmn:DataObject"].contains(
          child.kind,
        ) &&
        !is_a(doc, child, "ConversationNode")
      ) ||
      is_edge(child) ||
      @graph.data_association(child) {
      continue
    }
    if descendant(doc, child, entry) ||
      pool_process.map(fn(p) { descendant(doc, child, p) }).unwrap_or(false) ||
      (!members.is_empty() && inside_lane_member(doc, child, members)) {
      for child_shape in edit_representations(child) {
        guard bounds_node(child_shape).bind(read_bounds) is Some(b) else {
          continue
        }
        if addressed {
          if !encloses(old, b) {
            continue
          }
          // A stationary boundary event can straddle a nested frame. The
          // growth command has already checked it against the added bands.
          if !(preserve_static_children &&
            dx == 0.0 &&
            dy == 0.0 &&
            kind(child, "BoundaryEvent")) {
            validate_addressed_containment(doc, plane_shapes, child, b, b)
          }
          ignore(
            containing_representation(
              doc,
              plane_shapes,
              Set([entry.index]),
              b,
              self_id(child),
            ),
          )
        }
        let translated = { ..b, x: b.x + dx, y: b.y + dy, }
        if !encloses(next, translated) {
          raise fail(
            "outside-container",
            "Resizing would leave a child outside its container",
            id=self_id(child),
          )
        }
        // A grow-in-place edit must not reroute authored child connections
        // merely because the unchanged child was used to validate placement.
        if !preserve_static_children || dx != 0.0 || dy != 0.0 {
          moved[child_shape.index] = translated
        }
      }
    }
  }
  for boundary in doc.entries {
    if !kind(boundary, "BoundaryEvent") || boundary.index == entry.index {
      continue
    }
    let attachment = node_ref(doc, boundary, "attachedToRef")
    for boundary_shape in edit_representations(boundary) {
      guard bounds_node(boundary_shape).bind(read_bounds) is Some(b) else {
        continue
      }
      let host = if addressed {
        route_shape(
          doc,
          plane,
          attachment,
          None,
          None,
          Some({ x: b.x + b.width / 2.0, y: b.y + b.height / 2.0, }),
          Map([]),
        )
      } else {
        diagram_element(doc, plane, attachment)
      }
      if host is Some(host) &&
        moved.get(host.index) is Some(host_bounds) &&
        bounds_node(host).bind(read_bounds) is Some(original) {
        moved[boundary_shape.index] = dock(
          b,
          host_bounds,
          b.x + host_bounds.x - original.x,
          b.y + host_bounds.y - original.y,
        )
      }
    }
  }
  // Participant bands are separate DI shapes, scoped to one activity view.
  for band in doc.children(plane) {
    if band.kind == "bpmndi:BPMNShape" &&
      doc.resolve(band, attr(band, "choreographyActivityShape")) is Some(host) &&
      moved.get(host.index) is Some(next) &&
      bounds_node(host).bind(read_bounds) is Some(old) &&
      old.width > 0.0 &&
      old.height > 0.0 &&
      bounds_node(band).bind(read_bounds) is Some(b) {
      let sx = next.width / old.width
      let sy = next.height / old.height
      moved[band.index] = {
        x: next.x + (b.x - old.x) * sx,
        y: next.y + (b.y - old.y) * sy,
        width: b.width * sx,
        height: b.height * sy,
      }
    }
  }
  let originals : Map[Int32, Bounds] = Map([])
  let moved_ids : Set[String] = Set([])
  for index, bounds in moved {
    let shape = doc.entries[index]
    guard bounds_node(shape) is Some(box) && read_bounds(box) is Some(before) else {
      continue
    }
    originals[shape.index] = before
    moved_ids.insert(node_ref(doc, shape, "bpmnElement"))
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
  let translation_ids = if translate_internal_routes &&
    width is None &&
    height is None &&
    (dx != 0.0 || dy != 0.0) &&
    entry.node.uri == @model.bpmn &&
    is_a(doc, entry, "SubProcess") &&
    standard_route_di(shape, "BPMNShape") &&
    @di.shape_is_expanded(shape) &&
    (addressed || unique_implicit_route_shape(doc, plane_members, id)) &&
    unique_geometry_child(shape.node, @model.dc, "Bounds") is Some(_) &&
    doc.resolve_ref_attribute(shape, "bpmnElement").map(e => e.index) ==
    Some(entry.index) {
    Some(duplicate_ids(doc))
  } else {
    None
  }
  for geometry in plane_members {
    guard geometry.kind == "bpmndi:BPMNEdge" &&
      doc.resolve(geometry, attr(geometry, "bpmnElement")) is Some(edge) &&
      (is_edge(edge) || @graph.data_association(edge)) else {
      continue
    }
    let (source, target) = @graph.visual_edge_endpoints(doc, edge, geometry)
    let source = source.map(@model_ops.id).unwrap_or("")
    let target = target.map(@model_ops.id).unwrap_or("")
    if moved_ids.contains(source) || moved_ids.contains(target) {
      let endpoints = route_shapes(
        doc,
        plane,
        geometry.node,
        source,
        target,
        Some(geometry),
        originals,
      )
      let (a, b) = endpoints
      if a.map(fn(shape) { originals.contains(shape.index) }).unwrap_or(false) ||
        b.map(fn(shape) { originals.contains(shape.index) }).unwrap_or(false) {
        if kind(edge, "ConversationLink") {
          let owner = validate_connection(
            doc,
            plane,
            "ConversationLink",
            required(doc, source),
            required(doc, target),
          )
          if edge.parent != Some(owner.index) {
            raise fail(
              "invalid-containment",
              "Conversation link DI must belong to the owning collaboration",
              id~,
            )
          }
        }
        if translation_ids is Some(duplicates) &&
          identified_entry(entry, duplicates) &&
          !duplicates.contains(self_id(shape)) &&
          translate_subprocess_route(
            doc,
            plane_members,
            entry,
            geometry,
            edge,
            endpoints,
            originals,
            old,
            { x: dx, y: dy, },
            duplicates,
          ) {
          continue
        }
        reset_route(doc, geometry.node, endpoints, kind(edge, "MessageFlow"))
      }
    }
  }
}

///|
fn self_id(entry : @model.Entry) -> String {
  id(entry)
}

///|
fn deletion_closure(
  doc : Document,
  removed : Map[Int32, Bool],
  references : Array[@model.Reference],
) -> Unit {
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
      if (r.descriptor.uri == @model.bpmn || r.descriptor.uri == @model.bpmndi) &&
        r.target is Some(target) &&
        removed.contains(target.index) &&
        (
          (
            (is_edge(r.owner) || @graph.data_association(r.owner)) &&
            ["sourceRef", "targetRef"].contains(r.property)
          ) ||
          (r.property == "attachedToRef" && kind(r.owner, "BoundaryEvent")) ||
          (
            ["bpmnElement", "choreographyActivityShape"].contains(r.property) &&
            geometry_entry(r.owner)
          )
        ) {
        removed[r.owner.index] = true
      }
    }
    growing = removed.length() != size
  }
}

///|
pub fn delete(doc : Document, element_id : String) -> Unit raise Failure {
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
  deletion_closure(doc, removed, references)
  let before = removed.length()
  choreography_deletion(doc, removed, references)
  if removed.length() != before {
    deletion_closure(doc, removed, references)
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
/// Groups store captions in a referenced CategoryValue, not a name attribute.
fn group_value(
  doc : Document,
  group : @tree.Element,
  key : String,
  caption : String,
) -> Unit {
  let category = model_node("category")
  let value = model_node("categoryValue")
  let value_id = @di.fresh_id(doc, {}, key + "_category_value")
  value.set("id", value_id)
  value.set("value", caption)
  group.set("categoryValueRef", value_id)
  category.append(value)
  let content = doc.tree.root.content
  let pos = content
    .search_by(item => {
      match item {
        @tree.Child(child) =>
          (child.uri == @model.bpmndi && child.name_part == "BPMNDiagram") ||
          (child.uri == @model.bpmn && child.name_part == "relationship")
        _ => false
      }
    })
    .unwrap_or(content.length())
  content.insert(pos, @tree.Child(category))
}

///|
pub fn set_name(doc : Document, entry : @model.Entry, name : String) -> Unit {
  if kind(entry, "Group") {
    if doc.resolve(entry, attr(entry, "categoryValueRef")) is Some(value) &&
      kind(value, "CategoryValue") &&
      doc
      .references()
      .filter(r => r.target.map(t => t.index) == Some(value.index))
      .length() ==
      1 {
      value.node.set("value", name)
    } else {
      group_value(doc, entry.node, id(entry), name)
    }
  } else if kind(entry, "TextAnnotation") {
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
pub fn append_task(
  doc : Document,
  plane : @model.Entry,
  source : @model.Entry,
  node_id : String,
  flow_id : String,
  type_name : String,
  name : String,
  position : Point?,
) -> Unit raise Failure {
  guard @model_ops.concrete_task(type_name) else {
    raise fail(
      "unsupported-type",
      "Append requires a concrete task type",
      id=node_id,
    )
  }
  guard doc.parent(source) is Some(owner) &&
    is_a(doc, owner, "FlowElementsContainer") &&
    owner.id() is Some(owner_id) &&
    diagram_bounds(doc, plane, id(source)) is Some(_) else {
    raise fail(
      "invalid-containment",
      "Append requires a visible source in an identified flow scope",
      id=id(source),
    )
  }
  let memberships = doc
    .references()
    .filter(r => {
      r.property == "flowNodeRef" &&
      kind(r.owner, "Lane") &&
      r.target.map(e => e.index) == Some(source.index)
    })
    .map(r => r.owner)
  let lanes = memberships.filter(lane => {
    !memberships.any(other => {
      other.index != lane.index && descendant(doc, other, lane)
    })
  })
  if lanes.any(lane => lane.index != lanes[0].index) {
    raise fail(
      "ambiguous-lane",
      "Append requires one lane for the source",
      id=id(source),
    )
  }
  let { x, y, } = match position {
    Some(point) => point
    None => auto_task_position(doc, plane, source, lanes.get(0))
  }
  create(doc, plane, owner_id, type_name, node_id, name, x, y, None)
  doc.reindex()
  let current_plane = planes(doc)
    .iter()
    .find_first(e => physical_equal(e.node.content, plane.node.content))
    .unwrap()
  if lanes.get(0) is Some(lane) {
    guard diagram_bounds(doc, current_plane, id(lane)) is Some(container) &&
      diagram_bounds(doc, current_plane, node_id) is Some(bounds) &&
      encloses(container, bounds) else {
      raise fail(
        "outside-container",
        "The appended task must fit inside the source lane",
        id=node_id,
      )
    }
    let (path, _) = lane_path(doc, required(doc, id(lane)))
    add_lane_membership(path, node_id)
  }
  connect(
    doc,
    current_plane,
    flow_id,
    id(source),
    node_id,
    "SequenceFlow",
    None,
  )
}

///|
fn docked_point(
  doc : Document,
  endpoint : @model.Entry,
  p : Point,
  b : Bounds,
) -> Bool {
  let epsilon = 1.0e-7
  let rx = b.width / 2.0
  let ry = b.height / 2.0
  let dx = (p.x - (b.x + rx)).abs()
  let dy = (p.y - (b.y + ry)).abs()
  if dx > rx + epsilon || dy > ry + epsilon {
    return false
  }
  if rx > 0.0 && ry > 0.0 {
    let x = dx / rx
    let y = dy / ry
    if is_a(doc, endpoint, "Event") {
      return (x * x + y * y - 1.0).abs() <= epsilon
    }
    if is_a(doc, endpoint, "Gateway") {
      return (x + y - 1.0).abs() <= epsilon
    }
    if is_a(doc, endpoint, "ConversationNode") {
      return ((y - 1.0).abs() <= epsilon && x <= 0.5 + epsilon) ||
        (x + y / 2.0 - 1.0).abs() <= epsilon
    }
    if is_a(doc, endpoint, "Activity") ||
      is_a(doc, endpoint, "ChoreographyActivity") {
      let corner_x = rx.min(8.0)
      let corner_y = ry.min(8.0)
      let ox = (dx - (rx - corner_x)) / corner_x
      let oy = (dy - (ry - corner_y)) / corner_y
      if ox > 0.0 && oy > 0.0 {
        return (ox * ox + oy * oy - 1.0).abs() <= epsilon
      }
    }
  }
  (rx - dx).abs() <= epsilon || (ry - dy).abs() <= epsilon
}

///|
fn retained_docking(point : Point, previous : Point?, bounds : Bounds) -> Bool {
  guard previous is Some(p) && point.x == p.x && point.y == p.y else {
    return false
  }
  // A middle bend edit must preserve a previously accepted, rounded endpoint.
  // Do not grandfather off-box endpoints that the former rule would reject.
  let epsilon = 1.0e-7
  let dx = point.x - bounds.x
  let dy = point.y - bounds.y
  dx >= -epsilon &&
  dx <= bounds.width + epsilon &&
  dy >= -epsilon &&
  dy <= bounds.height + epsilon &&
  (
    dx.abs() <= epsilon ||
    (dx - bounds.width).abs() <= epsilon ||
    dy.abs() <= epsilon ||
    (dy - bounds.height).abs() <= epsilon
  )
}

///|
pub fn update_waypoints(
  doc : Document,
  address : @di.DiAddress,
  points : Array[Point],
) -> Unit raise Failure {
  let (plane, geometry) = @di.resolve_di(doc, address, "bpmndi:BPMNEdge")
  let edge = required(doc, node_ref(doc, geometry, "bpmnElement"))
  if !(is_edge(edge) || @graph.data_association(edge)) {
    raise fail(
      "unsupported-edge-edit",
      "No routing edit is defined for " + edge.kind,
      id=id(edge),
    )
  }
  if points.length() < 2 || points.any(p => !finite(p.x) || !finite(p.y)) {
    raise fail(
      "invalid-waypoints",
      "Provide at least two finite waypoints",
      id=id(edge),
    )
  }
  let (source, target) = @graph.visual_edge_endpoints(doc, edge, geometry)
  let (a, b) = route_shapes(
    doc,
    plane,
    geometry.node,
    source.map(id).unwrap_or(""),
    target.map(id).unwrap_or(""),
    Some(geometry),
    {},
  )
  let authored = geometry.node
    .children()
    .filter(node => node.uri == @model.di && node.name_part == "waypoint")
  let original_start = if authored.length() >= 2 {
    waypoint(authored[0])
  } else {
    None
  }
  let original_end = if authored.length() >= 2 {
    waypoint(authored[authored.length() - 1])
  } else {
    None
  }
  let new_start = points[0]
  let new_end = points[points.length() - 1]
  guard source is Some(source) &&
    target is Some(target) &&
    a.bind(bounds_node).bind(read_bounds) is Some(source_bounds) &&
    b.bind(bounds_node).bind(read_bounds) is Some(target_bounds) &&
    (
      docked_point(doc, source, new_start, source_bounds) ||
      retained_docking(new_start, original_start, source_bounds)
    ) &&
    (
      docked_point(doc, target, new_end, target_bounds) ||
      retained_docking(new_end, original_end, target_bounds)
    ) else {
    raise fail(
      "invalid-docking",
      "The first and last waypoints must touch the selected shape outlines",
      id=id(edge),
    )
  }
  if points.length() < @di.minimum_waypoint_count(geometry.node) {
    raise fail(
      "decorated-waypoints",
      "The edit would remove authored waypoint content",
      id=id(edge),
    )
  }
  @di.replace_waypoints(geometry.node, points)
}
