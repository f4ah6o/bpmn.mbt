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
fn expanded_growth_frame(
  doc : Document,
  shapes : Array[@model.Entry],
  owner : @model.Entry,
  child : Bounds,
  child_id : String,
) -> (@model.Entry, Bounds) raise Failure {
  guard containing_representation(
      doc,
      shapes,
      Set([owner.index]),
      child,
      child_id,
    )
    is Some(shape) &&
    is_true(doc, shape, "isExpanded") &&
    bounds_node(shape).bind(read_bounds) is Some(frame) else {
    raise growth_error(
      "Choose a task inside expanded subprocess representations", child_id,
    )
  }
  validate_extent(frame.x, frame.y, frame.width, frame.height, id(owner))
  (shape, frame)
}

///|
fn validate_growth(
  doc : Document,
  shapes : Array[@model.Entry],
  owner : @model.Entry,
  shape : @model.Entry,
  old : Bounds,
  next : Bounds,
  grown_enclosing : (@model.Entry, Bounds)?,
) -> Unit raise Failure {
  let owner_id = id(owner)
  validate_extent(next.x, next.y, next.width, next.height, owner_id)
  if has_attached_boundary(doc, owner) {
    raise growth_error(
      "Growth is not available with a boundary event on the subprocess", owner_id,
    )
  }

  // Test only the added bands. Authored shapes can already overlap the old frame.
  let right : Bounds = {
    x: old.x + old.width,
    y: old.y,
    width: next.width - old.width,
    height: next.height,
  }
  let bottom : Bounds = {
    x: old.x,
    y: old.y + old.height,
    width: old.width,
    height: next.height - old.height,
  }
  let (_, enclosing) = arrangement_context(
    doc,
    shapes,
    doc.references(),
    owner,
    old,
  )
  let message = "Growing the subprocess would overlap another shape or leave its container"
  for other in shapes {
    guard other.index != shape.index &&
      bounds_node(other).bind(read_bounds) is Some(bounds) else {
      continue
    }
    if enclosing.contains(other.index) {
      let limit = match grown_enclosing {
        Some((grown, final_bounds)) if grown.index == other.index =>
          final_bounds
        _ => bounds
      }
      if !encloses(limit, next) {
        raise growth_error(message, owner_id)
      }
    } else if (right.width > 0.0 && visual_overlap(right, bounds)) ||
      (bottom.height > 0.0 && visual_overlap(bottom, bounds)) {
      raise growth_error(message, owner_id)
    }
  }
}

///|
/// Grow the direct subprocess and, if needed, its immediate enclosing
/// subprocess. The caller commits the disposable candidate as one edit.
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
  let drilldown_root = match doc.resolve(plane, attr(plane, "bpmnElement")) {
    Some(root) if is_a(doc, root, "SubProcess") => {
      guard descendant(doc, task, root) else {
        raise growth_error("Choose a task inside the addressed plane", task_id)
      }
      Some(root.index)
    }
    _ => None
  }
  let shapes = doc.children(plane).filter(e => e.kind == "bpmndi:BPMNShape")
  let (container, frame) = expanded_growth_frame(
    doc, shapes, parent, old, task_id,
  )
  let mut enclosing = None
  let mut child = parent
  let mut child_frame = frame
  while Some(child.index) != drilldown_root &&
        doc.parent(child) is Some(ancestor) &&
        is_a(doc, ancestor, "SubProcess") {
    // The plane itself can represent its root without a separate frame.
    // If a root frame is present, validate it like any other in-plane frame.
    if Some(ancestor.index) == drilldown_root &&
      !shapes.any(shape => {
        doc.resolve(shape, attr(shape, "bpmnElement")).map(e => e.index) ==
        Some(ancestor.index)
      }) {
      break
    }
    let (ancestor_shape, ancestor_frame) = expanded_growth_frame(
      doc,
      shapes,
      ancestor,
      child_frame,
      id(child),
    )
    if child.index == parent.index {
      enclosing = Some((ancestor, ancestor_shape, ancestor_frame))
    }
    child = ancestor
    child_frame = ancestor_frame
  }
  if x == old.x && y == old.y {
    return false
  }
  if x < frame.x || y < frame.y {
    raise growth_error("A subprocess can only grow right or down", task_id)
  }
  let width = @cmp.maximum(frame.width, x + old.width + 24.0 - frame.x)
  let height = @cmp.maximum(frame.height, y + old.height + 24.0 - frame.y)
  if width > frame.width || height > frame.height {
    if has_attached_boundary(doc, task) {
      raise growth_error(
        "Growth is not available with a boundary event on the task", task_id,
      )
    }
    let next = { ..frame, width, height, }
    let outer_growth = match enclosing {
      Some((owner, outer, bounds)) if !encloses(bounds, next) => {
        let right = next.x + next.width - bounds.x
        let bottom = next.y + next.height - bounds.y
        let outer_next = {
          ..bounds,
          width: if right > bounds.width {
            right + 24.0
          } else {
            bounds.width
          },
          height: if bottom > bounds.height {
            bottom + 24.0
          } else {
            bounds.height
          },
        }
        validate_growth(doc, shapes, owner, outer, bounds, outer_next, None)
        Some((owner, outer, outer_next))
      }
      _ => None
    }
    validate_growth(
      doc,
      shapes,
      parent,
      container,
      frame,
      next,
      outer_growth.map(growth => {
        let (_, outer, bounds) = growth
        (outer, bounds)
      }),
    )
    if outer_growth is Some((owner, outer, bounds)) {
      move_shape(
        doc,
        plane,
        outer,
        owner,
        None,
        None,
        Some(bounds.width),
        Some(bounds.height),
        addressed=true,
        preserve_static_children=true,
      )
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
