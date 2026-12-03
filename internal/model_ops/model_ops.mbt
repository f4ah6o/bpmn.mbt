///|
using @model {type Document, type Failure}

///|
pub fn fail(code : String, message : String, id? : String) -> @model.Failure {
  @model.Failure::Failure(@model.diagnostic(code, message, element_id?=id))
}

///|
pub fn attr(entry : @model.Entry, name : String) -> String {
  entry.node.get(name).unwrap_or("")
}

///|
pub fn id(entry : @model.Entry) -> String {
  entry.id().unwrap_or("")
}

///|
pub fn kind(entry : @model.Entry, name : String) -> Bool {
  entry.kind == "bpmn:" + name
}

///|
pub fn inside_bpmn_metadata(
  doc : Document,
  entry : @model.Entry,
  matches_element : (@model.Entry, String, String) -> Bool,
) -> Bool {
  // Callers keep their own namespace and xsi:type checks.
  for ancestor = doc.parent(entry) {
    guard ancestor is Some(parent) else { return false }
    if matches_element(parent, "extensionElements", "ExtensionElements") ||
      matches_element(parent, "documentation", "Documentation") {
      return true
    }
    continue doc.parent(parent)
  }
}

///|
pub fn is_a(doc : Document, entry : @model.Entry, name : String) -> Bool {
  doc.is_a(entry, "bpmn:" + name)
}

///|
pub fn is_true(doc : Document, entry : @model.Entry, name : String) -> Bool {
  match doc.attribute(entry, name) {
    Some(True) => true
    _ => false
  }
}

///|
pub fn children_of(
  doc : Document,
  entry : @model.Entry,
  type_name : String,
) -> Array[@model.Entry] {
  doc.children(entry).filter(fn(child) { is_a(doc, child, type_name) })
}

///|
pub fn own_child(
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
pub fn has_child(parent : @model.Entry, name : String) -> Bool {
  own_child(parent.node, @model.bpmn, name) is Some(_)
}

///|
pub fn node_ref(doc : Document, entry : @model.Entry, name : String) -> String {
  doc.resolve_ref_attribute(entry, name).map(id).unwrap_or("")
}

///|
pub fn[T] first_some(a : T?, b : T?) -> T? {
  match a {
    Some(_) => a
    None => b
  }
}

///|
pub fn required(doc : Document, id : String) -> @model.Entry raise Failure {
  if doc.diagnostics.any(fn(issue) {
      issue.code == "duplicate-id" && issue.element_id == Some(id)
    }) {
    raise fail("duplicate-id", "The addressed BPMN ID is ambiguous", id~)
  }
  match doc.lookup(id) {
    Some(entry) => entry
    None => raise fail("unknown-element", "Unknown BPMN element", id~)
  }
}

///|
pub fn remove_children(
  node : @tree.Element,
  predicate : (@tree.Element) -> Bool,
) -> Unit {
  for i = node.content.length() - 1; i >= 0; i = i - 1 {
    if node.content[i] is @tree.Child(child) && predicate(child) {
      ignore(node.content.remove(i))
    }
  }
}

///|
pub fn model_node(name : String) -> @tree.Element {
  @tree.Element::new(name, @model.bpmn, "bpmn")
}

///|
pub fn concrete_task(type_name : String) -> Bool {
  [
    "Task", "UserTask", "ServiceTask", "ManualTask", "ScriptTask", "BusinessRuleTask",
    "SendTask", "ReceiveTask",
  ].contains(type_name)
}
