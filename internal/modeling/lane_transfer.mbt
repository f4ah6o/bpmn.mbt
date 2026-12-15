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
/// Transfer one existing task between direct leaf lanes of the same lane set.
/// Keep the process ownership and all flow references; only the lane
/// membership and addressed DI are edited. Use a disposable candidate.
pub fn move_task_to_lane(
  doc : Document,
  address : @di.DiAddress,
  lane_id : String,
  x : Double,
  y : Double,
) -> Unit raise Failure {
  let (plane, shape) = @di.resolve_di(doc, address, "bpmndi:BPMNShape")
  guard doc.resolve(shape, attr(shape, "bpmnElement")) is Some(task) &&
    is_a(doc, task, "Task") &&
    doc.parent(task) is Some(process) &&
    kind(process, "Process") &&
    in_plane(doc, plane, task) &&
    task.id() is Some(task_id) &&
    bounds_node(shape).bind(read_bounds) is Some(old) else {
    raise lane_transfer_error(
      "Choose a visible task directly in a process",
      address.di_key,
    )
  }
  if lane_shape_matches(doc, doc.entries, task).length() != 1 ||
    doc.entries.filter(entry => entry.id() == Some(task_id)).length() != 1 {
    raise lane_transfer_error(
      "The task must have exactly one identity and diagram shape", task_id,
    )
  }
  if has_attached_boundary(doc, task) {
    raise lane_transfer_error(
      "A task with a boundary event cannot change lane", task_id,
    )
  }
  let memberships = doc
    .references()
    .filter(membership => {
      membership.property == "flowNodeRef" &&
      kind(membership.owner, "Lane") &&
      membership.target.map(e => e.index) == Some(task.index)
    })
  guard memberships.length() == 1 &&
    memberships[0].owner.id() is Some(source_id) else {
    raise lane_transfer_error(
      "The task must belong to exactly one identified lane", task_id,
    )
  }
  let source = memberships[0].owner
  guard doc.lookup(lane_id) is Some(target) &&
    kind(target, "Lane") &&
    target.index != source.index &&
    doc.entries.filter(entry => entry.id() == Some(lane_id)).length() == 1 &&
    doc.entries.filter(entry => entry.id() == Some(source_id)).length() == 1 &&
    doc.parent(source) is Some(lane_set) &&
    kind(lane_set, "LaneSet") &&
    doc.parent(target).map(e => e.index) == Some(lane_set.index) &&
    doc.parent(lane_set).map(e => e.index) == Some(process.index) &&
    own_child(source.node, @model.bpmn, "childLaneSet") is None &&
    own_child(target.node, @model.bpmn, "childLaneSet") is None else {
    raise lane_transfer_error(
      "Choose a different leaf lane in the same process lane set", task_id,
    )
  }
  let shapes = doc.children(plane).filter(e => e.kind == "bpmndi:BPMNShape")
  let from_shapes = lane_shape_matches(doc, shapes, source)
  let to_shapes = lane_shape_matches(doc, shapes, target)
  guard from_shapes.length() == 1 &&
    to_shapes.length() == 1 &&
    bounds_node(from_shapes[0]).bind(read_bounds) is Some(from) &&
    bounds_node(to_shapes[0]).bind(read_bounds) is Some(to) &&
    encloses(from, old) &&
    !visual_overlap(from, to) else {
    raise lane_transfer_error(
      "The source and destination need distinct, unambiguous lane shapes", task_id,
    )
  }
  validate_extent(x, y, old.width, old.height, task_id)
  guard encloses(to, { ..old, x, y, }) else {
    raise fail(
      "outside-container",
      "The task must fit inside the destination lane",
      id=task_id,
    )
  }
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
  let from_pool = containing_representation(doc, shapes, pools, from, task_id)
  let to_pool = containing_representation(doc, shapes, pools, to, task_id)
  if from_pool.map(e => e.index) != to_pool.map(e => e.index) {
    raise lane_transfer_error("Changing pools is not supported", task_id)
  }
  // Normal addressed movement still enforces the original pool and refreshes
  // affected routes. Only the separately validated source lane is exempted.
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
    transfer_from_lane=source.index,
  )
  @model.remove_reference(doc, memberships[0])
  let reference = model_node("flowNodeRef")
  reference.set_text(task_id)
  target.node.append(reference)
  doc.reindex()
}

///|
/// The process owns the new node. The lane only references it, and its
/// bounds must be checked after any boundary-event docking has completed.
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
    kind(parent, "Process") &&
    kind(target, "Lane") &&
    doc.parent(target) is Some(lane_set) &&
    kind(lane_set, "LaneSet") &&
    lane_set.parent == Some(parent.index) &&
    own_child(target.node, @model.bpmn, "childLaneSet") is None else {
    raise fail(
      "invalid-lane",
      "Choose a direct leaf lane of the flow node's process",
      id=lane_id,
    )
  }
  let shapes = lane_shape_matches(doc, doc.children(plane), target)
  guard shapes.length() == 1 &&
    bounds_node(shapes[0]).bind(read_bounds) is Some(limit) else {
    raise fail(
      "invalid-lane",
      "The lane needs one visible shape in this diagram",
      id=lane_id,
    )
  }
  if !encloses(limit, bounds) {
    raise fail(
      "outside-container",
      "The flow node must fit inside the selected lane",
      id=node_id,
    )
  }
  let reference = model_node("flowNodeRef")
  reference.set_text(node_id)
  target.node.append(reference)
}
