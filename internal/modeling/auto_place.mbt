///|
fn append_auto_no_space(source : @model.Entry) -> Failure {
  fail(
    "no-auto-placement",
    "No nearby space for a connected task in this container",
    id=id(source),
  )
}

///|
/// Choose among nearby task-sized positions without moving any existing DI.
fn auto_task_position(
  doc : Document,
  plane : @model.Entry,
  source : @model.Entry,
  lane : @model.Entry?,
) -> Point raise Failure {
  let shapes = doc.children(plane).filter(e => e.kind == "bpmndi:BPMNShape")
  fn target(shape : @model.Entry) -> @model.Entry? {
    doc.resolve(shape, attr(shape, "bpmnElement"))
  }
  let source_shapes = shapes.filter(shape => {
    target(shape).map(e => e.index) == Some(source.index)
  })
  guard source_shapes is [shape] &&
    bounds_node(shape).bind(read_bounds) is Some(origin) else {
    raise fail(
      "ambiguous-auto-placement",
      "Auto-place requires exactly one source shape with bounds in this diagram",
      id=id(source),
    )
  }
  if !finite(origin.x) ||
    !finite(origin.y) ||
    !finite(origin.x + origin.width) ||
    !finite(origin.y + origin.height) {
    raise append_auto_no_space(source)
  }
  let source_lanes = doc
    .references()
    .filter_map(r => {
      if r.property == "flowNodeRef" &&
        kind(r.owner, "Lane") &&
        r.target is Some(node) &&
        descendant(doc, source, node) {
        Some(r.owner)
      } else {
        None
      }
    })
  fn is_container(entry : @model.Entry) -> Bool {
    (kind(entry, "Lane") && source_lanes.any(l => descendant(doc, l, entry))) ||
    (
      kind(entry, "Participant") &&
      doc
      .resolve(entry, attr(entry, "processRef"))
      .map(p => descendant(doc, source, p))
      .unwrap_or(false)
    ) ||
    (
      is_a(doc, entry, "FlowElementsContainer") &&
      entry.index != source.index &&
      descendant(doc, source, entry)
    )
  }

  let mut min_x = -1.0e9
  let mut min_y = -1.0e9
  let mut max_x = 1.0e9 - default_shape_width
  let mut max_y = 1.0e9 - default_shape_height
  let mut lane_visible = lane is None
  let mut horizontal = true
  let structural = Set([])
  let obstacles : Array[Bounds] = []
  for shape in shapes {
    guard bounds_node(shape).bind(read_bounds) is Some(rect) else { continue }
    if target(shape) is Some(entry) {
      if kind(entry, "Group") {
        // An annotation group is a transparent overlay, not a container.
        continue
      }
      if is_container(entry) {
        if structural.contains(entry.index) {
          raise fail(
            "ambiguous-auto-placement",
            "Auto-place requires one representation of each source container",
            id=id(source),
          )
        }
        structural.insert(entry.index)
        if !encloses(rect, origin) {
          raise append_auto_no_space(source)
        }
        let strip = kind(entry, "Lane") || kind(entry, "Participant")
        let horizontal_shape = shape.node.get("isHorizontal") is None ||
          is_true(doc, shape, "isHorizontal")
        if lane.map(l => l.index) == Some(entry.index) {
          lane_visible = true
          horizontal = horizontal_shape
        } else if lane is None && kind(entry, "Participant") {
          horizontal = horizontal_shape
        }
        let inset_x = if strip && horizontal_shape { 28.0 } else { 0.0 }
        let inset_y = if strip && !horizontal_shape { 28.0 } else { 0.0 }
        min_x = min_x.max(rect.x + inset_x)
        min_y = min_y.max(rect.y + inset_y)
        max_x = max_x.min(rect.x + rect.width - default_shape_width)
        max_y = max_y.min(rect.y + rect.height - default_shape_height)
        continue
      }
    }
    obstacles.push(rect)
  }
  guard lane_visible && min_x <= max_x && min_y <= max_y else {
    raise append_auto_no_space(source)
  }
  let gap = 40.0
  let x = origin.x + (origin.width - default_shape_width) / 2.0
  let y = origin.y + (origin.height - default_shape_height) / 2.0
  let right : Point = { x: origin.x + origin.width + gap, y, }
  let left : Point = { x: origin.x - default_shape_width - gap, y, }
  let down : Point = { x, y: origin.y + origin.height + gap, }
  let up : Point = { x, y: origin.y - default_shape_height - gap, }
  let anchors : Array[Point] = if horizontal {
    [right, down, up, left]
  } else {
    [down, right, left, up]
  }
  fn candidate(anchor : Point, dx : Int32, dy : Int32) -> Point? {
    let x = (anchor.x + dx.to_double() * 24.0).max(min_x).min(max_x)
    let y = (anchor.y + dy.to_double() * 24.0).max(min_y).min(max_y)
    let clearance = 8.0
    if obstacles.any(rect => {
        x < rect.x + rect.width + clearance &&
        x + default_shape_width + clearance > rect.x &&
        y < rect.y + rect.height + clearance &&
        y + default_shape_height + clearance > rect.y
      }) {
      None
    } else {
      Some({ x, y, })
    }
  }
  // Search a fixed number of rings around the four directional anchors.
  // Order is stable regardless of the authored sibling order.
  for radius in 0..<=8 {
    for anchor in anchors {
      for dx in -radius..<=radius {
        let dy = radius - dx.abs()
        if candidate(anchor, dx, dy) is Some(point) {
          return point
        }
        if dy != 0 && candidate(anchor, dx, -dy) is Some(point) {
          return point
        }
      }
    }
  }
  raise append_auto_no_space(source)
}
