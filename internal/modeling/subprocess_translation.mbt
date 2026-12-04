///|
fn has_canonical_route_type(
  entry : @model.Entry,
  uri : String,
  local_name : String,
  direct : Bool,
) -> Bool {
  guard entry.node.get("type", uri="http://www.w3.org/2001/XMLSchema-instance")
    is Some(value) else {
    return direct
  }
  // The model may fall back to the physical tag for an unknown xsi:type.
  let qname = value.trim(chars=" \t\r\n")
  match qname.split_once(":") {
    Some((prefix, name)) =>
      name == local_name &&
      @model.valid_id(prefix.to_owned()) &&
      entry.scope.get(prefix.to_owned()) == Some(uri)
    None => qname == local_name && entry.scope.get("") == Some(uri)
  }
}

///|
fn standard_sequence_flow(flow : @model.Entry) -> Bool {
  let name = flow.node.name_part
  kind(flow, "SequenceFlow") &&
  flow.property == "flowElements" &&
  flow.node.uri == @model.bpmn &&
  (name == "sequenceFlow" || name == "flowElement") &&
  has_canonical_route_type(
    flow,
    @model.bpmn,
    "tSequenceFlow",
    name == "sequenceFlow",
  )
}

///|
fn standard_route_di(entry : @model.Entry, name : String) -> Bool {
  let direct = entry.node.uri == @model.bpmndi && entry.node.name_part == name
  entry.kind == "bpmndi:" + name &&
  (
    direct ||
    (entry.node.uri == @model.di && entry.node.name_part == "DiagramElement")
  ) &&
  has_canonical_route_type(entry, @model.bpmndi, name, direct)
}

///|
fn unique_geometry_child(
  parent : @tree.Element,
  uri : String,
  name : String,
) -> @tree.Element? {
  match
    parent
    .children()
    .filter(child => child.uri == uri && child.name_part == name) {
    [child] => Some(child)
    _ => None
  }
}

///|
fn unique_implicit_route_shape(
  doc : Document,
  plane_members : Array[@model.Entry],
  semantic_id : String,
) -> Bool {
  // Match the implicit route resolver's pool, including derived shapes.
  plane_members
  .filter(candidate => {
    doc.is_a(candidate, "bpmndi:BPMNShape") &&
    node_ref(doc, candidate, "bpmnElement") == semantic_id &&
    bounds_node(candidate).bind(read_bounds) is Some(_)
  })
  .length() ==
  1
}

///|
fn translated_endpoint(
  doc : Document,
  plane_members : Array[@model.Entry],
  geometry : @model.Entry,
  endpoint : @model.Entry,
  shape : @model.Entry,
  property : String,
  originals : Map[Int32, Bounds],
  frame : Bounds,
  delta : Point,
  duplicates : Set[String],
) -> Bool {
  guard identified_entry(endpoint, duplicates) &&
    standard_route_di(shape, "BPMNShape") &&
    !duplicates.contains(id(shape)) &&
    endpoint.node.uri == @model.bpmn &&
    endpoint.property == "flowElements" &&
    is_a(doc, endpoint, "FlowNode") &&
    doc.resolve_ref_attribute(shape, "bpmnElement").map(e => e.index) ==
    Some(endpoint.index) &&
    originals.get(shape.index) is Some(before) &&
    encloses(frame, before) &&
    unique_geometry_child(shape.node, @model.dc, "Bounds").bind(read_bounds)
    is Some(after) &&
    after == { ..before, x: before.x + delta.x, y: before.y + delta.y, } else {
    return false
  }
  // An explicit DI endpoint must agree with the semantic endpoint. Without
  // one, proximity alone cannot identify the endpoint representation.
  match geometry.node.get(property) {
    Some(value) =>
      doc.resolve(geometry, value).map(e => e.index) == Some(shape.index)
    None => unique_implicit_route_shape(doc, plane_members, id(endpoint))
  }
}

///|
fn subprocess_owns_flow(
  doc : Document,
  subprocess : @model.Entry,
  flow : @model.Entry,
) -> Bool {
  for owner = doc.parent(flow) {
    guard owner is Some(owner) &&
      owner.node.uri == @model.bpmn &&
      is_a(doc, owner, "SubProcess") else {
      return false
    }
    if owner.index == subprocess.index {
      return true
    }
    guard owner.property == "flowElements" else { return false }
    continue doc.parent(owner)
  }
}

///|
fn translated_coordinates(x : Double, y : Double, delta : Point) -> Point? {
  let x = x + delta.x
  let y = y + delta.y
  if x.is_inf() || x.is_nan() || y.is_inf() || y.is_nan() {
    None
  } else {
    Some({ x, y, })
  }
}

///|
fn write_translated_coordinates(
  node : @tree.Element,
  point : Point,
  delta : Point,
) -> Unit {
  if delta.x != 0.0 {
    node.set("x", point.x.to_string())
  }
  if delta.y != 0.0 {
    node.set("y", point.y.to_string())
  }
}

///|
fn translate_subprocess_route(
  doc : Document,
  plane_members : Array[@model.Entry],
  subprocess : @model.Entry,
  geometry : @model.Entry,
  flow : @model.Entry,
  endpoints : (@model.Entry?, @model.Entry?),
  originals : Map[Int32, Bounds],
  frame : Bounds,
  delta : Point,
  duplicates : Set[String],
) -> Bool {
  guard standard_sequence_flow(flow) &&
    standard_route_di(geometry, "BPMNEdge") &&
    identified_entry(flow, duplicates) &&
    !duplicates.contains(id(geometry)) &&
    subprocess_owns_flow(doc, subprocess, flow) &&
    doc.resolve_ref_attribute(flow, "sourceRef") is Some(source) &&
    doc.resolve_ref_attribute(flow, "targetRef") is Some(target) &&
    source.parent == flow.parent &&
    target.parent == flow.parent &&
    endpoints is (Some(a), Some(b)) &&
    translated_endpoint(
      doc, plane_members, geometry, source, a, "sourceElement", originals, frame,
      delta, duplicates,
    ) &&
    translated_endpoint(
      doc, plane_members, geometry, target, b, "targetElement", originals, frame,
      delta, duplicates,
    ) else {
    return false
  }
  translate_authored_route(geometry.node, delta, frame~)
}

///|
fn translate_authored_route(
  edge : @tree.Element,
  delta : Point,
  frame? : Bounds,
) -> Bool {
  // Validate the whole route before mutating any existing XML nodes.
  let updates : Array[(@tree.Element, Point)] = []
  for node in edge.children() {
    if node.uri == @model.di && node.name_part == "waypoint" {
      guard waypoint(node) is Some(point) &&
        !(frame is Some(b) &&
        (
          point.x < b.x ||
          point.x > b.x + b.width ||
          point.y < b.y ||
          point.y > b.y + b.height
        )) &&
        translated_coordinates(point.x, point.y, delta) is Some(next) else {
        return false
      }
      updates.push((node, next))
    }
  }
  guard updates.length() >= 2 else { return false }
  for update in updates {
    let (node, point) = update
    write_translated_coordinates(node, point, delta)
  }
  if unique_geometry_child(edge, @model.bpmndi, "BPMNLabel").bind(label => {
      unique_geometry_child(label, @model.dc, "Bounds")
    })
    is Some(label) &&
    @di.number(label, "x") is Some(x) &&
    @di.number(label, "y") is Some(y) &&
    translated_coordinates(x, y, delta) is Some(point) {
    write_translated_coordinates(label, point, delta)
  }
  true
}
