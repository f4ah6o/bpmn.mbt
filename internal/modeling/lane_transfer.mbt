///|
fn lane_transfer_error(message : String, id : String) -> Failure {
  fail("invalid-lane-transfer", message, id~)
}

///|
fn lane_shape_matches(
  doc : Document,
  entries : Array[@model.Entry],
  owner : @model.Entry,
) -> Array[@model.Entry] {
  entries.filter(e => {
    e.kind == "bpmndi:BPMNShape" &&
    doc.resolve(e, attr(e, "bpmnElement")).map(target => target.index) ==
    Some(owner.index)
  })
}

///|
/// Resolve a lane only through explicit LaneSet/Lane ownership. Its path
/// ends at the nearest flow container, never at an enclosing process.
fn lane_path(
  doc : Document,
  leaf : @model.Entry,
) -> (Array[@model.Entry], @model.Entry) raise Failure {
  let path = []
  let mut cursor = leaf
  while true {
    guard kind(cursor, "Lane") &&
      doc.parent(cursor) is Some(set) &&
      kind(set, "LaneSet") &&
      doc.parent(set) is Some(owner) else {
      break
    }
    path.push(cursor)
    if is_a(doc, owner, "FlowElementsContainer") {
      return (path, owner)
    }
    cursor = owner
  }
  raise lane_transfer_error(
    "The lane must belong to a flow container",
    id(leaf),
  )
}

///|
fn lane_leaf(entry : @model.Entry) -> Bool {
  kind(entry, "Lane") &&
  own_child(entry.node, @model.bpmn, "childLaneSet") is None
}

///|
fn add_lane_membership(path : Array[@model.Entry], node_id : String) -> Unit {
  for lane in path {
    let reference = model_node("flowNodeRef")
    reference.set_text(node_id)
    let content = lane.node.content
    let at = content
      .search_by(item => {
        match item {
          @tree.Child(child) =>
            child.uri == @model.bpmn && child.name_part == "childLaneSet"
          _ => false
        }
      })
      .unwrap_or(content.length())
    content.insert(at, @tree.Child(reference))
  }
}

///|
fn lane_bounds(
  doc : Document,
  shapes : Array[@model.Entry],
  path : Array[@model.Entry],
) -> Bounds raise Failure {
  let mut limit = None
  for lane in path {
    let visual = lane_shape_matches(doc, shapes, lane)
    if visual.is_empty() && limit is Some(_) {
      continue
    }
    guard visual is [shape] &&
      bounds_node(shape).bind(read_bounds) is Some(bounds) else {
      raise lane_transfer_error(
        "Choose a lane with a single visible shape",
        id(lane),
      )
    }
    if limit is Some(inner) {
      if !encloses(bounds, inner) {
        raise lane_transfer_error(
          "The leaf lane is outside its ancestor",
          id(lane),
        )
      }
    } else {
      limit = Some(bounds)
    }
  }
  return limit.unwrap()
}

///|
fn lane_pool(
  doc : Document,
  shapes : Array[@model.Entry],
  process : @model.Entry,
  bounds : Bounds,
) -> @model.Entry? raise Failure {
  let pools = Set([])
  for participant in doc.entries {
    if kind(participant, "Participant") &&
      doc
      .resolve(participant, attr(participant, "processRef"))
      .map(e => e.index) ==
      Some(process.index) {
      pools.insert(participant.index)
    }
  }
  containing_representation(doc, shapes, pools, bounds, id(process))
}

///|
/// Never convert sequence flows into messages or leave data bindings behind.
/// Reuse external MessageFlows only when the other end remains in a different pool.
fn check_lane_reparent(
  doc : Document,
  group : Array[@model.Entry],
  source : @model.Entry,
  target : @model.Entry,
) -> Unit raise Failure {
  fn moved(e : @model.Entry) -> Bool {
    group.any(node => descendant(doc, e, node))
  }
  for reference in doc.references() {
    guard reference.target is Some(other) else { continue }
    if reference.property == "flowNodeRef" && kind(reference.owner, "Lane") {
      continue
    }
    if moved(other) && kind(reference.owner, "MessageFlow") {
      let end_name = if reference.property == "sourceRef" {
        "targetRef"
      } else {
        "sourceRef"
      }
      guard doc.resolve(reference.owner, attr(reference.owner, end_name))
        is Some(peer) &&
        !descendant(doc, peer, target) &&
        !moved(peer) &&
        doc.resolve(peer, attr(peer, "processRef")).map(e => e.index) !=
        Some(target.index) else {
        raise lane_transfer_error(
          "Moving would create a same-pool message flow",
          id(other),
        )
      }
    }
    if (
        moved(reference.owner) &&
        !moved(other) &&
        descendant(doc, other, source)
      ) ||
      (
        moved(other) &&
        !moved(reference.owner) &&
        descendant(doc, reference.owner, source)
      ) {
      raise lane_transfer_error(
        "Disconnect process-local flows or data references before moving to another pool",
        id(group[0]),
      )
    }
  }
}

///|
/// Move a lane-owned activity, its boundary events and visible descendants
/// atomically. Only independent process-local graphs may change process.
pub fn move_task_to_lane(
  doc : Document,
  address : @di.DiAddress,
  lane_id : String,
  x : Double,
  y : Double,
) -> Unit raise Failure {
  let (plane, shape) = @di.resolve_di(doc, address, "bpmndi:BPMNShape")
  guard doc.resolve(shape, attr(shape, "bpmnElement")) is Some(task) &&
    is_a(doc, task, "Activity") &&
    doc.parent(task) is Some(process) &&
    in_plane(doc, plane, task) &&
    task.id() is Some(task_id) &&
    bounds_node(shape).bind(read_bounds) is Some(old) else {
    raise lane_transfer_error("Choose a visible activity", address.di_key)
  }
  let refs = doc.references()
  let leaves = refs.filter(r => {
    r.property == "flowNodeRef" &&
    lane_leaf(r.owner) &&
    r.target.map(e => e.index) == Some(task.index)
  })
  guard leaves is [link] &&
    link.owner.id() is Some(source_id) &&
    doc.lookup(lane_id) is Some(target) &&
    lane_leaf(target) &&
    source_id != lane_id &&
    in_plane(doc, plane, target) &&
    doc.entries.filter(e => e.id() == Some(lane_id)).length() == 1 &&
    doc.entries.filter(e => e.id() == Some(source_id)).length() == 1 else {
    raise lane_transfer_error(
      "Choose a different unambiguous leaf lane", task_id,
    )
  }
  let (origin, owner) = lane_path(doc, link.owner)
  let (destination, next_owner) = lane_path(doc, target)
  let reparent = process.index != next_owner.index
  if owner.index != process.index ||
    (
      !reparent &&
      origin.last().unwrap().parent != destination.last().unwrap().parent
    ) ||
    (reparent && !(kind(process, "Process") && kind(next_owner, "Process"))) {
    raise lane_transfer_error(
      "Lanes must belong to the same hierarchy or distinct process pools", task_id,
    )
  }
  let shapes = doc.children(plane).filter(e => e.kind == "bpmndi:BPMNShape")
  let from = lane_bounds(doc, shapes, origin)
  let to = lane_bounds(doc, shapes, destination)
  if !encloses(from, old) || visual_overlap(from, to) {
    raise lane_transfer_error(
      "The source and destination need distinct lane geometry", task_id,
    )
  }
  validate_extent(x, y, old.width, old.height, task_id)
  guard encloses(to, { ..old, x, y, }) else {
    raise fail(
      "outside-container",
      "The activity must fit inside the destination lane",
      id=task_id,
    )
  }
  let group = [task]
  for e in doc.entries {
    if kind(e, "BoundaryEvent") && node_ref(doc, e, "attachedToRef") == task_id {
      group.push(e)
    }
  }
  for node in group {
    guard node.id() is Some(key) &&
      node.parent == task.parent &&
      doc.entries.filter(e => e.id() == Some(key)).length() == 1 &&
      lane_shape_matches(doc, doc.entries, node) is [visual] &&
      visual.parent == Some(plane.index) &&
      bounds_node(visual).bind(read_bounds) is Some(box) &&
      encloses(from, box) &&
      encloses(to, { ..box, x: box.x + x - old.x, y: box.y + y - old.y, }) else {
      raise lane_transfer_error(
        "Activity and attachments must each have a unique shape fitting both lanes",
        task_id,
      )
    }
    let seen = Set([])
    for r in refs {
      if r.property == "flowNodeRef" &&
        r.target.map(e => e.index) == Some(node.index) {
        if !origin.any(l => l.index == r.owner.index) ||
          seen.contains(r.owner.index) {
          raise lane_transfer_error("Ambiguous lane membership", key)
        }
        seen.insert(r.owner.index)
      }
    }
  }
  let a = lane_pool(doc, shapes, process, from)
  let b = lane_pool(doc, shapes, next_owner, to)
  if reparent {
    guard a is Some(first) && b is Some(second) && first.index != second.index else {
      raise lane_transfer_error(
        "Cross-process transfer requires distinct visible pools", task_id,
      )
    }
    check_lane_reparent(doc, group, process, next_owner)
  } else {
    if a.map(e => e.index) != b.map(e => e.index) {
      raise lane_transfer_error(
        "Cannot change pool representations of one process", task_id,
      )
    }
    if is_a(doc, process, "SubProcess") {
      guard lane_shape_matches(doc, shapes, process) is [frame] &&
        bounds_node(frame).bind(read_bounds) is Some(limit) &&
        encloses(limit, from) &&
        encloses(limit, to) else {
        raise lane_transfer_error(
          "Both lanes must fit in the same subprocess", task_id,
        )
      }
    }
  }
  for visual in shapes {
    if doc.resolve(visual, attr(visual, "bpmnElement")) is Some(child) &&
      child.index != task.index &&
      descendant(doc, child, task) {
      guard bounds_node(visual).bind(read_bounds) is Some(box) &&
        encloses(old, box) else {
        raise lane_transfer_error(
          "Child outside the selected activity",
          id(child),
        )
      }
    }
  }
  move_shape(
    doc,
    plane,
    shape,
    task,
    Some(x),
    Some(y),
    None,
    None,
    addressed=true,
    validated_lane_transfer=true,
    translate_internal_routes=true,
  )
  for node in group {
    for r in refs {
      if r.property == "flowNodeRef" &&
        r.target.map(e => e.index) == Some(node.index) {
        @model.remove_reference(doc, r)
      }
    }
    add_lane_membership(destination, id(node))
    if reparent {
      for prefix, uri in node.scope {
        if next_owner.scope.get(prefix) != Some(uri) &&
          !node.node.declarations.contains(prefix) {
          node.node.declarations[prefix] = uri
        }
      }
      if !node.scope.contains("") && next_owner.scope.contains("") {
        node.node.declarations[""] = ""
      }
      remove_children(process.node, child => {
        physical_equal(child.content, node.node.content)
      })
      insert_semantic_node(doc, next_owner, node.node, "flowElement")
    }
  }
  doc.reindex()
}

///|
fn assign_created_lane(
  doc : Document,
  plane : @model.Entry,
  parent : @model.Entry,
  lane_id : String,
  type_name : String,
  node_id : String,
  bounds : Bounds,
) -> Unit raise Failure {
  let target = required(doc, lane_id)
  guard doc.registry.is_a("bpmn:" + type_name, "bpmn:FlowNode") &&
    lane_leaf(target) &&
    flow_scope(doc, target) == Some(parent.index) else {
    raise fail(
      "invalid-lane",
      "Choose a leaf lane of the flow node's container",
      id=lane_id,
    )
  }
  let (path, _) = lane_path(doc, target)
  let shapes = lane_shape_matches(doc, doc.children(plane), target)
  guard shapes.length() == 1 &&
    bounds_node(shapes[0]).bind(read_bounds) is Some(_) else {
    raise fail(
      "invalid-lane",
      "The lane needs one visible shape in this diagram",
      id=lane_id,
    )
  }
  let limit = lane_bounds(doc, doc.children(plane), path)
  if !encloses(limit, bounds) {
    raise fail(
      "outside-container",
      "The flow node must fit inside the selected lane",
      id=node_id,
    )
  }
  add_lane_membership(path, node_id)
}
