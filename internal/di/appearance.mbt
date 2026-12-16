///|
/// Review authored placement separately from interchange validity. The
/// attribute applicability rules in §12.2.3.3 are recommendations.
pub fn validate_appearance(doc : Document) -> Array[@model.Diagnostic] {
  let result = []
  fn warn(e : @model.Entry, code : String, message : String) -> Unit {
    result.push(e.located(code, message, severity="warning"))
  }
  for diagram in diagrams(doc) {
    guard doc.parent(diagram) is Some(root) && root.kind == "bpmn:Definitions" else {
      continue
    }
    for plane in doc.children(diagram) {
      guard plane.kind == "bpmndi:BPMNPlane" else { continue }
      let views : Map[Int32, Array[Bounds]] = Map([])
      let nodes = []
      for shape in doc.children(plane) {
        guard shape.kind == "bpmndi:BPMNShape" &&
          resolve_visual(doc, shape, "bpmnElement") is Some(e) &&
          e.node.uri == @model.bpmn else {
          continue
        }
        let band = shape.node.get("participantBandKind") is Some(_)
        if shape.node.get("isHorizontal") is Some(_) &&
          !["bpmn:Lane", "bpmn:Participant"].contains(e.kind) {
          warn(
            shape, "appearance-orientation", "isHorizontal applies to pools and lanes",
          )
        }
        if shape.node.get("isExpanded") is Some(_) &&
          !@model_ops.is_a(doc, e, "SubProcess") &&
          ![
            "bpmn:SubChoreography", "bpmn:CallActivity", "bpmn:CallChoreography",
          ].contains(e.kind) {
          warn(
            shape, "appearance-expansion", "isExpanded applies to nested or called activities",
          )
        }
        if shape.node.get("isMarkerVisible") is Some(_) &&
          e.kind != "bpmn:ExclusiveGateway" {
          warn(
            shape, "appearance-marker", "isMarkerVisible applies to exclusive gateways",
          )
        }
        if shape.node.get("isMessageVisible") is Some(_) && !band {
          warn(
            shape, "appearance-envelope", "isMessageVisible applies to participant bands",
          )
        }
        guard own_child(shape.node, @model.dc, "Bounds") is Some(box) &&
          read_bounds(box) is Some(b) else {
          continue
        }
        let instances = views.get(e.index).unwrap_or([])
        instances.push(b)
        views[e.index] = instances
        nodes.push((shape, e, b))
      }
      for node in nodes {
        let (shape, e, b) = node
        if e.kind == "bpmn:BoundaryEvent" &&
          doc.resolve_ref_attribute(e, "attachedToRef") is Some(host) {
          let candidates = views.get(host.index).unwrap_or([])
          if candidates.is_empty() {
            warn(
              shape, "appearance-host", "The boundary event's activity has no shape on this plane",
            )
          } else if !candidates.any(rect => touches_border(rect, b)) {
            warn(
              shape, "appearance-boundary", "The boundary event does not overlap its activity border",
            )
          }
        }
        if shape.node.get("participantBandKind") is Some(role) &&
          resolve_visual(doc, shape, "choreographyActivityShape")
          is Some(activity) &&
          activity.parent == Some(plane.index) &&
          own_child(activity.node, @model.dc, "Bounds") is Some(box) &&
          read_bounds(box) is Some(frame) {
          if (b.x - frame.x).abs() > 1 ||
            (b.width - frame.width).abs() > 1 ||
            b.y < frame.y - 1 ||
            b.y + b.height > frame.y + frame.height + 1 ||
            (role.has_prefix("top_") && (b.y - frame.y).abs() > 1) ||
            (
              role.has_prefix("bottom_") &&
              (b.y + b.height - frame.y - frame.height).abs() > 1
            ) {
            warn(
              shape, "appearance-band", "Participant band bounds disagree with the activity frame",
            )
          }
        }
      }
    }
  }
  result
}

///|
/// An event is painted as a circle inside its bounds. Accept any overlap
/// between its disk and a rectangular activity border, with 1px tolerance.
fn touches_border(rect : Bounds, event : Bounds) -> Bool {
  let x = event.x + event.width / 2
  let y = event.y + event.height / 2
  let radius = (if event.width < event.height {
      event.width
    } else {
      event.height
    }) /
    2 +
    1
  let right = rect.x + rect.width
  let bottom = rect.y + rect.height
  let dx = if x < rect.x {
    rect.x - x
  } else if x > right {
    x - right
  } else {
    0.0
  }
  let dy = if y < rect.y {
    rect.y - y
  } else if y > bottom {
    y - bottom
  } else {
    0.0
  }
  if dx > 0 || dy > 0 {
    dx * dx + dy * dy <= radius * radius
  } else {
    x - rect.x <= radius ||
    right - x <= radius ||
    y - rect.y <= radius ||
    bottom - y <= radius
  }
}
