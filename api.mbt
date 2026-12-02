///|
pub using @model {
  type Document,
  type Diagnostic,
  type Failure,
  parse,
  stringify,
}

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
fn fail(code : String, message : String, id? : String) -> @model.Failure {
  @model.Failure::Failure(@model.diagnostic(code, message, element_id?=id))
}

///|
fn attr(entry : @model.Entry, name : String) -> String {
  entry.node.get(name).unwrap_or("")
}

///|
fn id(entry : @model.Entry) -> String {
  entry.id().unwrap_or("")
}

///|
fn kind(entry : @model.Entry, name : String) -> Bool {
  entry.kind == "bpmn:" + name
}

///|
fn is_a(doc : Document, entry : @model.Entry, name : String) -> Bool {
  doc.is_a(entry, "bpmn:" + name)
}

///|
fn is_true(doc : Document, entry : @model.Entry, name : String) -> Bool {
  match doc.attribute(entry, name) {
    Some(True) => true
    _ => false
  }
}

///|
fn children_of(
  doc : Document,
  entry : @model.Entry,
  type_name : String,
) -> Array[@model.Entry] {
  doc.children(entry).filter(fn(child) { is_a(doc, child, type_name) })
}

///|
fn own_child(
  parent : @tree.Element,
  uri : String,
  name : String,
) -> @tree.Element? {
  parent
  .children()
  .iter()
  .find_first(fn(e) { e.uri == uri && e.name_part == name })
}

///|
fn has_child(parent : @model.Entry, name : String) -> Bool {
  own_child(parent.node, @model.bpmn, name) is Some(_)
}

///|
fn node_ref(doc : Document, entry : @model.Entry, name : String) -> String {
  doc.resolve(entry, attr(entry, name)).map(id).unwrap_or("")
}

///|
fn number(node : @tree.Element, name : String) -> Double? {
  guard node.get(name) is Some(value) else { return None }
  let result = @string.parse_double(value) catch { _ => return None }
  if result.is_nan() || result.is_inf() {
    None
  } else {
    Some(result)
  }
}

///|
fn read_bounds(node : @tree.Element) -> Bounds? {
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
fn set_bounds(node : @tree.Element, bounds : Bounds) -> Unit {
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
fn diagrams(doc : Document) -> Array[@model.Entry] {
  doc.entries.filter(fn(entry) { entry.kind == "bpmndi:BPMNDiagram" })
}

///|
fn fresh_id(doc : Document, used : Map[String, Bool], base : String) -> String {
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
fn[T] first_some(a : T?, b : T?) -> T? {
  match a {
    Some(_) => a
    None => b
  }
}
