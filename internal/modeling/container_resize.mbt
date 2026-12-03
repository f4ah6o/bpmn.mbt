///|
fn growth_error(message : String, id : String) -> Failure {
  fail("invalid-container-growth", message, id~)
}

///|
fn visual_overlap(a : Bounds, b : Bounds) -> Bool {
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height
}

///|
fn has_attached_boundary(doc : Document, host : @model.Entry) -> Bool {
  doc.entries.any(e => {
    kind(e, "BoundaryEvent") &&
    doc.resolve(e, attr(e, "attachedToRef")).map(entry => entry.index) ==
    Some(host.index)
  })
}

///|
/// Enlarge one expanded subprocess to the right/bottom and move the addressed
/// task. The caller must use a disposable editor candidate: growth and move are
/// validated with the same containment/routing rules and committed together.
pub fn move_task_growing_subprocess(
  doc : Document,
  address : @di.DiAddress,
  x : Double,
  y : Double,
) -> Bool raise Failure {
  let (plane, shape) = @di.resolve_di(doc, address, "bpmndi:BPMNShape")
  guard doc.resolve(shape, attr(shape, "bpmnElement")) is Some(task) &&
    is_a(doc, task, "Task") &&
    doc.parent(task) is Some(parent) &&
    is_a(doc, parent, "SubProcess") &&
    bounds_node(shape).bind(read_bounds) is Some(old) else {
    raise growth_error(
      "Choose a task directly inside an expanded subprocess",
      address.di_key,
    )
  }
  let task_id = id(task)
  validate_extent(x, y, old.width, old.height, task_id)
  let shapes = doc.children(plane).filter(e => e.kind == "bpmndi:BPMNShape")
  guard containing_representation(
      doc,
      shapes,
      Set([parent.index]),
      old,
      task_id,
    )
    is Some(container) &&
    is_true(doc, container, "isExpanded") &&
    bounds_node(container).bind(read_bounds) is Some(frame) else {
    raise growth_error(
      "Choose a task directly inside an expanded subprocess", task_id,
    )
  }
  if x == old.x && y == old.y {
    return false
  }
  if x < frame.x || y < frame.y {
    raise growth_error("A subprocess can only grow right or down", task_id)
  }
  let right = x + old.width
  let bottom = y + old.height
  let width = @cmp.maximum(frame.width, right + 24.0 - frame.x)
  let height = @cmp.maximum(frame.height, bottom + 24.0 - frame.y)
  if width > frame.width || height > frame.height {
    if has_attached_boundary(doc, task) || has_attached_boundary(doc, parent) {
      raise growth_error(
        "Growth is not available with a boundary event on the task or subprocess",
        task_id,
      )
    }
    let next = { ..frame, width, height, }
    // Compare the added area, not the entire grown frame. An authored shape
    // may already overlap the untouched frame (e.g. a child's boundary event).
    let added_right : Bounds = {
      x: frame.x + frame.width,
      y: frame.y,
      width: width - frame.width,
      height,
    }
    let added_bottom : Bounds = {
      x: frame.x,
      y: frame.y + frame.height,
      width: frame.width,
      height: height - frame.height,
    }
    let (_, enclosing) = arrangement_context(
      doc,
      shapes,
      doc.references(),
      task,
      old,
    )
    for other in shapes {
      guard other.index != container.index &&
        bounds_node(other).bind(read_bounds) is Some(bounds) else {
        continue
      }
      if enclosing.contains(other.index) && encloses(bounds, next) {
        continue
      }
      if (added_right.width > 0.0 && visual_overlap(added_right, bounds)) ||
        (added_bottom.height > 0.0 && visual_overlap(added_bottom, bounds)) {
        raise growth_error(
          "Growing the subprocess would overlap another shape or leave its container",
          task_id,
        )
      }
    }
    move_shape(
      doc,
      plane,
      container,
      parent,
      None,
      None,
      Some(width),
      Some(height),
      addressed=true,
      preserve_static_children=true,
    )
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
  )
  true
}
