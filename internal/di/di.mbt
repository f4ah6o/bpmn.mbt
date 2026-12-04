///|
using @model_ops {own_child}

///|
using @model {type Document}

///|
#derive(Eq, ToJson)
pub(all) struct Point {
  x : Double
  y : Double
}

///|
#derive(Eq, ToJson)
pub(all) struct Bounds {
  x : Double
  y : Double
  width : Double
  height : Double
}

///|
pub fn number(node : @tree.Element, name : String) -> Double? {
  guard node.get(name) is Some(value) else { return None }
  let result = @string.parse_double(value) catch { _ => return None }
  if result.is_nan() || result.is_inf() {
    None
  } else {
    Some(result)
  }
}

///|
pub fn read_bounds(node : @tree.Element) -> Bounds? {
  guard number(node, "x") is Some(x) &&
    number(node, "y") is Some(y) &&
    number(node, "width") is Some(width) &&
    number(node, "height") is Some(height) &&
    width > 0 &&
    height > 0 else {
    return None
  }
  Some({ x, y, width, height, })
}

///|
fn append_bounds(node : @tree.Element, bounds : Bounds) -> Unit {
  let child = @tree.Element::new("Bounds", @model.dc, "dc")
  set_bounds(child, bounds)
  node.append(child)
}

///|
pub fn set_bounds(node : @tree.Element, bounds : Bounds) -> Unit {
  node.set("x", bounds.x.to_string())
  node.set("y", bounds.y.to_string())
  node.set("width", bounds.width.to_string())
  node.set("height", bounds.height.to_string())
}

///|
fn append_waypoint(node : @tree.Element, point : Point) -> Unit {
  let child = @tree.Element::new("waypoint", @model.di, "di")
  child.set("x", point.x.to_string())
  child.set("y", point.y.to_string())
  node.append(child)
}

///|
pub fn diagrams(doc : Document) -> Array[@model.Entry] {
  doc.entries.filter(fn(entry) { entry.kind == "bpmndi:BPMNDiagram" })
}

///|
fn is_bpmn_shape(shape : @model.Entry) -> Bool {
  let node = shape.node
  let direct = node.uri == @model.bpmndi && node.name_part == "BPMNShape"
  guard direct || (node.uri == @model.di && node.name_part == "DiagramElement") else {
    return false
  }
  let xsi = "http://www.w3.org/2001/XMLSchema-instance"
  guard node.get("type", uri=xsi) is Some(text) else {
    return direct && shape.kind == "bpmndi:BPMNShape"
  }
  // Resolve the canonical QName against the element's in-scope declarations.
  let name = text.trim(chars=" \t\n\r")
  match name.split_once(":") {
    Some((prefix, local_name)) =>
      local_name == "BPMNShape" &&
      @model.valid_id(prefix.to_owned()) &&
      shape.scope.get(prefix.to_owned()) == Some(@model.bpmndi)
    None => name == "BPMNShape" && shape.scope.get("") == Some(@model.bpmndi)
  }
}

///|
/// Read the unqualified BPMNShape attribute using XML Schema boolean whitespace.
pub fn shape_is_expanded(shape : @model.Entry) -> Bool {
  guard shape.node.get("isExpanded") is Some(text) else { return false }
  let value = text.trim(chars=" \t\n\r")
  (value == "true" || value == "1") && is_bpmn_shape(shape)
}

///|
pub fn fresh_id(
  doc : Document,
  used : Map[String, Bool],
  base : String,
) -> String {
  let mut candidate = base
  let mut index = 2
  while doc.ids.contains(candidate) || used.contains(candidate) {
    candidate = base + "_" + index.to_string()
    index += 1
  }
  used[candidate] = true
  candidate
}

///|
pub fn diagram_ids(doc : Document) -> Array[String] {
  diagrams(doc).filter_map(id => id.id())
}

///|
fn route(source : Bounds, target : Bounds, message : Bool) -> Array[Point] {
  let sx = source.x + source.width / 2.0
  let sy = source.y + source.height / 2.0
  let tx = target.x + target.width / 2.0
  let ty = target.y + target.height / 2.0
  if message &&
    (
      source.y + source.height <= target.y ||
      target.y + target.height <= source.y
    ) {
    let from = if sy <= ty { source.y + source.height } else { source.y }
    let to = if sy <= ty { target.y } else { target.y + target.height }
    let middle = (from + to) / 2.0
    [
      { x: sx, y: from, },
      { x: sx, y: middle, },
      { x: tx, y: middle, },
      { x: tx, y: to, },
    ]
  } else if source.x + source.width < target.x && (ty - sy).abs() > 110.0 {
    let down = ty > sy
    let from = if down { source.y + source.height } else { source.y }
    let middle = (from + ty) / 2.0
    let bend = target.x - 32.0
    [
      { x: sx, y: from, },
      { x: sx, y: middle, },
      { x: bend, y: middle, },
      { x: bend, y: ty, },
      { x: target.x, y: ty, },
    ]
  } else if source.x + source.width < target.x {
    let from = source.x + source.width
    let middle = (from + target.x) / 2.0
    [
      { x: from, y: sy, },
      { x: middle, y: sy, },
      { x: middle, y: ty, },
      { x: target.x, y: ty, },
    ]
  } else {
    let from = source.x + source.width
    let top = @cmp.minimum(source.y, target.y) - 24.0
    [
      { x: from, y: sy, },
      { x: from + 24.0, y: sy, },
      { x: from + 24.0, y: top, },
      { x: target.x - 24.0, y: top, },
      { x: target.x - 24.0, y: ty, },
      { x: target.x, y: ty, },
    ]
  }
}

///|
pub fn route_points(
  source : Bounds,
  target : Bounds,
  message : Bool,
) -> Array[Point] {
  let points = []
  for point in route(source, target, message) {
    if points.last() != Some(point) {
      points.push(point)
    }
  }
  points
}

///|
pub fn write_route(
  edge : @tree.Element,
  source : Bounds,
  target : Bounds,
  message : Bool,
) -> Unit {
  for point in route_points(source, target, message) {
    append_waypoint(edge, point)
  }
}

///|
fn is_waypoint(node : @tree.Element) -> Bool {
  node.uri == @model.di && node.name_part == "waypoint"
}

///|
fn authored_waypoint(node : @tree.Element) -> Bool {
  !node.content.is_empty() ||
  node.attributes.any(a => {
    a.uri != "" || (a.name_part != "x" && a.name_part != "y")
  }) ||
  node.declarations.values().any(uri => uri != @model.di)
}

///|
pub fn minimum_waypoint_count(edge : @tree.Element) -> Int32 {
  let previous = edge.children().filter(is_waypoint)
  if previous.length() > 2 {
    2 + previous[1:previous.length() - 1].filter(authored_waypoint).length()
  } else {
    2
  }
}

///|
/// Keep authored endpoint and intermediate waypoint data, adding coincident
/// points when a shorter automatic route needs extra authored waypoints.
pub fn replace_waypoints(edge : @tree.Element, points : Array[Point]) -> Unit {
  guard points.length() >= 2 else { return }
  let previous = edge.children().filter(is_waypoint)
  let interior = if previous.length() > 2 {
    previous[1:previous.length() - 1].filter(authored_waypoint)
  } else {
    []
  }
  let ordered = points.copy()
  while ordered.length() < interior.length() + 2 {
    ordered.insert(ordered.length() - 1, ordered[ordered.length() - 2])
  }
  let output = []
  for index, point in ordered {
    let node = (if index == 0 {
      previous.get(0)
    } else if index == ordered.length() - 1 && previous.length() > 1 {
      previous.last()
    } else {
      interior.get(index - 1)
    }).unwrap_or(@tree.Element::new("waypoint", @model.di, "di"))
    node.set("x", point.x.to_string())
    node.set("y", point.y.to_string())
    output.push(@tree.Child(node))
  }
  // Retain label and extension nodes and their relative order.
  let content = edge.content.copy()
  edge.content.clear()
  let mut written = false
  for item in content {
    match item {
      @tree.Child(node) if is_waypoint(node) =>
        if !written {
          edge.content.append(output)
          written = true
        }
      @tree.Child(node) if !written &&
        node.uri == @model.bpmndi &&
        node.name_part == "BPMNLabel" => {
        edge.content.append(output)
        edge.content.push(item)
        written = true
      }
      _ => edge.content.push(item)
    }
  }
  if !written {
    edge.content.append(output)
  }
}

///|
pub fn diagram_node(name : String) -> @tree.Element {
  @tree.Element::new(name, @model.bpmndi, "bpmndi")
}

///|
pub fn make_shape(
  node_id : String,
  shape_id : String,
  bounds : Bounds,
  expanded : Bool,
) -> @tree.Element {
  let shape = diagram_node("BPMNShape")
  shape.set("id", shape_id)
  shape.set("bpmnElement", node_id)
  if expanded {
    shape.set("isExpanded", "true")
  }
  append_bounds(shape, bounds)
  shape
}

///|
pub fn label_bounds(di_entry : @tree.Element) -> Bounds? {
  own_child(di_entry, @model.bpmndi, "BPMNLabel").bind(fn(label) {
    own_child(label, @model.dc, "Bounds").bind(read_bounds)
  })
}

///|
pub fn waypoint(node : @tree.Element) -> Point? {
  if node.uri == @model.di &&
    node.name_part == "waypoint" &&
    number(node, "x") is Some(x) &&
    number(node, "y") is Some(y) {
    Some({ x, y, })
  } else {
    None
  }
}

///|
pub fn geometry_entry(entry : @model.Entry) -> Bool {
  [@model.bpmndi, @model.dc, @model.di].contains(entry.node.uri)
}

///|
#derive(Eq, ToJson)
pub(all) struct DiAddress {
  diagram_key : String
  di_key : String
}

///|
pub struct AddressedDiagram {
  key : String
  diagram : @model.Entry
  plane : @model.Entry?
}

///|
pub struct AddressedDi {
  key : String
  entry : @model.Entry
  element_id : String
}

///|
fn occurrence_key(
  entry : @model.Entry,
  group : String,
  counts : Map[String, Int32],
) -> String {
  guard entry.id() is None else { return entry.id().unwrap() }
  let occurrence = counts.get(group).unwrap_or(0)
  counts[group] = occurrence + 1
  "#" + group + "/" + occurrence.to_string()
}

///|
pub fn addressed_diagrams(doc : Document) -> Array[AddressedDiagram] {
  let counts = Map([])
  diagrams(doc).map(fn(diagram) {
    let plane = doc
      .children(diagram)
      .iter()
      .find_first(p => p.kind == "bpmndi:BPMNPlane")
    // Diagrams without planes were omitted from detailed diffs and have no DI address.
    let key = match plane {
      Some(plane) =>
        occurrence_key(
          diagram,
          @model_ops.node_ref(doc, plane, "bpmnElement"),
          counts,
        )
      None => diagram.id().unwrap_or("")
    }
    { key, diagram, plane, }
  })
}

///|
pub fn addressed_entries(
  doc : Document,
  diagram : AddressedDiagram,
) -> Array[AddressedDi] {
  guard diagram.plane is Some(plane) else { return [] }
  let counts = Map([])
  let entries = doc.children(plane) +
    doc.children(diagram.diagram).filter(e => e.kind == "bpmndi:BPMNLabelStyle")
  entries.map(fn(entry) {
    let raw = @model_ops.attr(entry, "bpmnElement")
    let element_id = doc.resolve(entry, raw).map(@model_ops.id).unwrap_or(raw)
    let key = occurrence_key(entry, entry.kind + "/" + element_id, counts)
    { key, entry, element_id, }
  })
}

///|
pub fn resolve_diagram(
  doc : Document,
  key : String,
) -> AddressedDiagram raise @model.Failure {
  let matches = addressed_diagrams(doc).filter(d => d.key == key && key != "")
  match matches {
    [diagram] => diagram
    [] =>
      raise @model_ops.fail(
        "unknown-diagram",
        "Unknown BPMN diagram key",
        id=key,
      )
    _ =>
      raise @model_ops.fail(
        "ambiguous-diagram",
        "BPMN diagram key matches multiple diagrams",
        id=key,
      )
  }
}

///|
pub fn resolve_di(
  doc : Document,
  address : DiAddress,
  expected_kind : String,
) -> (@model.Entry, @model.Entry) raise @model.Failure {
  let diagram = resolve_diagram(doc, address.diagram_key)
  guard diagram.plane is Some(plane) else {
    raise @model_ops.fail(
      "missing-plane",
      "A diagram plane is required for the edit",
      id=address.diagram_key,
    )
  }
  if doc
    .children(diagram.diagram)
    .filter(p => p.kind == "bpmndi:BPMNPlane")
    .length() !=
    1 {
    raise @model_ops.fail(
      "ambiguous-diagram",
      "BPMN diagram has multiple planes",
      id=address.diagram_key,
    )
  }
  let matches = addressed_entries(doc, diagram).filter(e => {
    e.key == address.di_key
  })
  guard matches is [item] else {
    if matches.is_empty() {
      raise @model_ops.fail(
        "unknown-di",
        "Unknown DI key in this diagram",
        id=address.di_key,
      )
    }
    raise @model_ops.fail(
      "ambiguous-di",
      "DI key matches multiple entries in this diagram",
      id=address.di_key,
    )
  }
  if item.entry.kind != expected_kind {
    raise @model_ops.fail(
      "wrong-di-kind",
      "DI address requires " + expected_kind,
      id=address.di_key,
    )
  }
  (plane, item.entry)
}
