///|
priv struct ArrangementShape {
  key : String
  index : Int32
  bounds : Bounds
}

///|
fn arrangement_error(message : String) -> Failure {
  fail("invalid-arrangement", message)
}

///|
/// Compare the model containers and their specific representations, not just
/// the BPMN parent ID: a process can appear in more than one visible pool.
fn arrangement_context(
  doc : Document,
  shapes : Array[@model.Entry],
  references : Array[@model.Reference],
  entry : @model.Entry,
  bounds : Bounds,
) -> (Array[Int32], Array[Int32]) raise Failure {
  let owners : Set[Int32] = Set([])
  let represented : Array[Int32] = []
  let mut cursor = doc.parent(entry)
  while cursor is Some(parent) {
    if is_a(doc, parent, "SubProcess") {
      owners.insert(parent.index)
    } else if kind(parent, "Process") {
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
      if containing_representation(doc, shapes, pools, bounds, id(entry))
        is Some(pool) {
        represented.push(pool.index)
      }
      break
    }
    cursor = doc.parent(parent)
  }
  for reference in references {
    if reference.property == "flowNodeRef" &&
      kind(reference.owner, "Lane") &&
      reference.target is Some(node) &&
      descendant(doc, entry, node) {
      let mut lane = Some(reference.owner)
      while lane is Some(owner) && kind(owner, "Lane") {
        owners.insert(owner.index)
        lane = doc.parent(owner).bind(parent => doc.parent(parent))
      }
    }
  }
  let scope = []
  for owner in owners {
    scope.push(owner)
    if containing_representation(doc, shapes, Set([owner]), bounds, id(entry))
      is Some(shape) {
      represented.push(shape.index)
    }
  }
  scope.sort()
  represented.sort()
  (scope, represented)
}

///|
pub fn arrangement_positions(
  doc : Document,
  diagram_key : String,
  di_keys : Array[String],
  distribute~ : Bool,
  horizontal~ : Bool,
) -> Array[(String, Point)] raise Failure {
  let minimum = if distribute { 3 } else { 2 }
  if di_keys.length() < minimum {
    let action = if distribute {
      "Distribute needs at least three shapes"
    } else {
      "Align needs at least two shapes"
    }
    raise arrangement_error(action)
  }
  let view = @di.resolve_diagram(doc, diagram_key)
  guard view.plane is Some(plane) else {
    raise arrangement_error("Choose an active diagram with shapes")
  }
  let shapes = doc.children(plane).filter(e => e.kind == "bpmndi:BPMNShape")
  let references = doc.references()
  let selected = Set([])
  let group : Array[ArrangementShape] = []
  let mut context = None
  for key in di_keys {
    let (_, shape) = @di.resolve_di(
      doc,
      { diagram_key, di_key: key, },
      "bpmndi:BPMNShape",
    )
    guard doc.resolve(shape, attr(shape, "bpmnElement")) is Some(entry) &&
      is_a(doc, entry, "FlowNode") &&
      !is_a(doc, entry, "SubProcess") &&
      !kind(entry, "BoundaryEvent") &&
      entry.parent is Some(parent) &&
      is_a(doc, doc.entries[parent], "FlowElementsContainer") &&
      bounds_node(shape).bind(read_bounds) is Some(bounds) else {
      raise arrangement_error(
        "Choose flow node shapes other than containers and boundary events",
      )
    }
    if selected.contains(entry.index) {
      raise arrangement_error("Choose one representation of each flow node")
    }
    selected.insert(entry.index)
    validate_extent(bounds.x, bounds.y, bounds.width, bounds.height, id(entry))
    let scope = (
      parent,
      arrangement_context(doc, shapes, references, entry, bounds),
    )
    if context is Some(previous) && previous != scope {
      raise arrangement_error(
        "Choose shapes within the same flow container and lane",
      )
    }
    context = Some(scope)
    group.push({ key, index: shape.index, bounds, })
  }

  fn start(shape : ArrangementShape) -> Double {
    if horizontal {
      shape.bounds.x
    } else {
      shape.bounds.y
    }
  }
  fn size(shape : ArrangementShape) -> Double {
    if horizontal {
      shape.bounds.width
    } else {
      shape.bounds.height
    }
  }
  group.sort_by((a, b) => {
    let order = start(a).compare(start(b))
    if order == 0 {
      a.index.compare(b.index)
    } else {
      order
    }
  })
  let first = start(group[0])
  let end = group.length() - 1
  let total = group.fold(init=0.0, (sum, shape) => sum + size(shape))
  let gap = if distribute {
    let available = start(group[end]) + size(group[end]) - first - total
    if available < -1.0e-8 {
      raise arrangement_error(
        "Not enough space between the outer shapes to distribute without overlap",
      )
    }
    available.max(0.0) / end.to_double()
  } else {
    0.0
  }
  let destinations = []
  let mut next = first
  for i, shape in group {
    // Keep both endpoints unchanged when distributing.
    if (!distribute || (i > 0 && i < end)) &&
      (start(shape) - next).abs() > 1.0e-8 {
      let p : Point = if horizontal {
        { x: next, y: shape.bounds.y, }
      } else {
        { x: shape.bounds.x, y: next, }
      }
      destinations.push((shape.key, p))
    }
    if distribute {
      next = next + size(shape) + gap
    }
  }
  destinations
}
