///|
/// Semantic XML subtree. Attributes and tag use unqualified XML names.
pub(all) struct ModelElement {
  tag : String
  xsi_type : String?
  attributes : Map[String, String]
  children : Array[ModelElement]
  text : String?
}

///|
/// Generated from the two semantic schemas. Each content particle has
/// (tag or substitution head, local type or "", min, max with 0 = unbounded).
priv struct ModelType {
  base : String
  abstract_type : Bool
  attrs : Map[String, (String, Bool)]
  slots : Array[(String, String, Int32, Int32)]
  mixed : Bool
}

///|
let model_xsi = "http://www.w3.org/2001/XMLSchema-instance"

///|
fn invalid_model(message : String) -> Failure {
  fail("invalid-model-element", message)
}

///|
/// Match local declarations first at their position and otherwise follow
/// substitution groups (e.g. humanPerformer -> performer -> resourceRole).
fn model_slot(parent : String, tag : String) -> (Int32, String)? {
  guard model_types.get(parent) is Some(spec) else { return None }
  for i, slot in spec.slots {
    let (head, local_name, _, _) = slot
    if local_name != "" {
      if head == tag {
        return Some((i, local_name))
      }
      continue
    }
    if head == "bpmndi:BPMNDiagram" {
      if tag == head {
        return Some((i, ""))
      }
      continue
    }
    guard model_tags.get(tag) is Some((kind, _, false)) else { continue }
    let mut current = tag
    while current != "" {
      if current == head {
        return Some((i, kind))
      }
      guard model_tags.get(current) is Some((_, next, _)) else { break }
      current = next
    }
  }
  None
}

///|
fn model_kind(declared : String, chosen : String?) -> String raise Failure {
  if declared.has_prefix("xsd:") && chosen is None {
    return declared
  }
  let kind = chosen.unwrap_or(declared)
  guard model_types.get(kind) is Some(spec) && !spec.abstract_type else {
    raise invalid_model("Expected a concrete BPMN type for " + declared)
  }
  let mut current = kind
  while current != "" {
    if current == declared {
      return kind
    }
    guard model_types.get(current) is Some(base) else { break }
    current = base.base
  }
  raise invalid_model(kind + " cannot specialize " + declared)
}

///|
/// Verify every ancestor so an ID in extension data cannot address a
/// lookalike BPMN node. An existing xsi:type must also resolve to BPMN.
fn entry_model_kind(doc : Document, entry : Entry) -> String raise Failure {
  guard entry.node.uri == @model.bpmn else {
    raise invalid_model("Expected a BPMN semantic element")
  }
  let declared = match doc.parent(entry) {
    None if entry.node.name_part == "definitions" => "tDefinitions"
    Some(parent) => {
      let kind = entry_model_kind(doc, parent)
      guard model_slot(kind, entry.node.name_part) is Some((_, child)) else {
        raise invalid_model("Not a BPMN child of " + kind)
      }
      child
    }
    _ => raise invalid_model("Expected BPMN definitions")
  }
  let xsi = entry.node
    .get("type", uri=model_xsi)
    .map(value => {
      let v = value.trim().to_owned()
      match v.split_once(":") {
        Some((_, local_name)) => local_name.to_owned()
        None => v
      }
    })
  let kind = model_kind(declared, xsi)
  guard entry.accepts_bpmn_schema_type(kind[1:].to_owned()) else {
    raise invalid_model("Unsupported xsi:type or xsi:nil")
  }
  kind
}

///|
fn model_address(
  doc : Document,
  id : String?,
  path : Array[(String, Int32)],
) -> (Entry, String) raise Failure {
  let mut entry = match id {
    Some(id) => required(doc, id)
    None => doc.entries[0]
  }
  for step in path {
    let (tag, offset) = step
    let matches = doc
      .children(entry)
      .filter(child => {
        child.node.uri == @model.bpmn && child.node.name_part == tag
      })
    guard offset >= 0 && offset < matches.length() else {
      raise invalid_model("Missing path step " + tag)
    }
    entry = matches[offset]
  }
  (entry, entry_model_kind(doc, entry))
}

///|
fn valid_integer(value : String, bounded : Bool) -> Bool {
  let digits = if value.has_prefix("-") || value.has_prefix("+") {
    value[1:].to_owned()
  } else {
    value
  }
  if digits.is_empty() {
    return false
  }
  let mut number = 0L
  for c in digits {
    if c < '0' || c > '9' {
      return false
    }
    if bounded {
      number = number * 10L + (c.to_int() - 48).to_int64()
      if number > 2147483648L {
        return false
      }
    }
  }
  number < 2147483648L || value.has_prefix("-")
}

///|
fn validate_model_value(
  kind : String,
  raw : String,
  scope : Map[String, String],
) -> Unit raise Failure {
  for c in raw {
    let n = c.to_int()
    if (n < 32 && n != 9 && n != 10 && n != 13) || n == 65534 || n == 65535 {
      raise invalid_model("Invalid XML character")
    }
  }
  let value = raw.trim().to_owned()
  let valid = match kind {
    "xsd:ID" => @model.valid_id(raw)
    "xsd:IDREF" => @model.valid_id(value)
    "xsd:QName" =>
      match value.split_once(":") {
        Some((prefix, local_name)) =>
          @model.valid_id(prefix.to_owned()) &&
          @model.valid_id(local_name.to_owned()) &&
          scope.contains(prefix.to_owned())
        None => @model.valid_id(value)
      }
    "xsd:boolean" => ["true", "false", "1", "0"].contains(value)
    "xsd:int" | "xsd:integer" => valid_integer(value, kind == "xsd:int")
    _ =>
      model_enums
      .get(kind)
      .map(options => options.contains(raw))
      .unwrap_or(true)
  }
  if !valid {
    raise invalid_model("Invalid value for " + kind)
  }
}

///|
fn model_attribute(kind : String, name : String) -> String raise Failure {
  guard model_types.get(kind) is Some(spec) &&
    spec.attrs.get(name) is Some((attr, _)) else {
    raise invalid_model("Undeclared attribute " + name + " on " + kind)
  }
  attr
}

///|
fn model_text(
  node : @tree.Element,
  kind : String,
  text : String?,
  scope : Map[String, String],
) -> Unit raise Failure {
  let simple = kind.has_prefix("xsd:")
  if text is Some(value) {
    guard simple || (model_types.get(kind) is Some(spec) && spec.mixed) else {
      raise invalid_model("Text not allowed on " + kind)
    }
    validate_model_value(kind, value, scope)
    node.set_text(value)
  } else if simple {
    raise invalid_model("Expected text for " + node.name_part)
  }
}

///|
fn insert_model_child(
  parent : @tree.Element,
  kind : String,
  child : @tree.Element,
  position : Int32,
) -> Unit {
  for i, item in parent.content {
    guard item is Child(sibling) else { continue }
    let tag = if sibling.uri == @model.bpmn {
      sibling.name_part
    } else if sibling.uri == @model.bpmndi && sibling.name_part == "BPMNDiagram" {
      "bpmndi:BPMNDiagram"
    } else {
      continue
    }
    if model_slot(kind, tag) is Some((slot, _)) && slot > position {
      parent.content.insert(i, @tree.Child(child))
      return
    }
  }
  parent.append(child)
}

///|
fn validate_content(node : @tree.Element, kind : String) -> Unit raise Failure {
  guard model_types.get(kind) is Some(spec) else { return }
  for name, attr in spec.attrs {
    if attr.1 && node.get(name) is None {
      raise invalid_model("Missing " + name + " on " + kind)
    }
  }
  let counts = Array::make(spec.slots.length(), 0)
  let present = Map([])
  for child in node.children() {
    if child.uri != @model.bpmn {
      continue
    }
    let tag = child.name_part
    guard model_slot(kind, tag) is Some((i, _)) else {
      raise invalid_model(tag + " is not allowed in " + kind)
    }
    counts[i] += 1
    present[tag] = true
  }
  for i, slot in spec.slots {
    let (head, _, min, max) = slot
    if counts[i] < min || (max != 0 && counts[i] > max) {
      raise invalid_model("Invalid number of " + head + " in " + kind)
    }
  }
  if ["timeDate", "timeDuration", "timeCycle"]
    .filter(s => present.contains(s))
    .length() >
    1 {
    raise invalid_model("Only one timer choice is allowed")
  }
  if (
      present.contains("resourceRef") &&
      present.contains("resourceAssignmentExpression")
    ) ||
    (
      present.contains("resourceParameterBinding") &&
      !present.contains("resourceRef")
    ) {
    raise invalid_model("Invalid resource role choice")
  }
}

///|
/// Avoid rebinding a prefix that is also used in a QName-valued property.
fn model_prefix(
  scope : Map[String, String],
  preferred : String,
  uri : String,
) -> String {
  let mut prefix = preferred
  while scope.contains(prefix) && scope.get(prefix) != Some(uri) {
    prefix = prefix + "_"
  }
  scope[prefix] = uri
  prefix
}

///|
fn make_model_element(
  doc : Document,
  spec : ModelElement,
  parent : String,
  depth : Int32,
  scope : Map[String, String],
  ids : Map[String, Bool],
) -> (Int32, @tree.Element) raise Failure {
  guard depth <= @tree.max_element_depth else {
    raise invalid_model("XML depth exceeded")
  }
  guard model_slot(parent, spec.tag) is Some((position, declared)) else {
    raise invalid_model(spec.tag + " is not allowed in " + parent)
  }
  let kind = model_kind(declared, spec.xsi_type)
  let scope = scope.copy()
  let prefix = model_prefix(scope, "bpmn", @model.bpmn)
  let node = @tree.Element::new(spec.tag, @model.bpmn, prefix)
  if spec.xsi_type is Some(chosen) {
    let xsi = model_prefix(scope, "xsi", model_xsi)
    node.set("type", prefix + ":" + chosen, uri=model_xsi, prefix=xsi)
  }
  for name, value in spec.attributes {
    let attr = model_attribute(kind, name)
    validate_model_value(attr, value, scope)
    if attr == "xsd:ID" {
      guard !ids.contains(value) && doc.lookup(value) is None else {
        raise fail("duplicate-id", "Duplicate BPMN id", id=value)
      }
      ids[value] = true
    }
    node.set(name, value)
  }
  for child in spec.children {
    let (slot, nested) = make_model_element(
      doc,
      child,
      kind,
      depth + 1,
      scope,
      ids,
    )
    insert_model_child(node, kind, nested, slot)
  }
  model_text(node, kind, spec.text, scope)
  validate_content(node, kind)
  (position, node)
}

///|
/// Reindex the candidate once the whole subtree exists. Local forward
/// references can point to later siblings. Imported QNames stay external.
fn check_model_references(
  doc : Document,
  changed : @tree.Element,
  creating : Bool,
  attributes : Map[String, String?],
  text : String?,
) -> Unit raise Failure {
  doc.reindex()
  let scope = Map([])
  for entry in doc.entries {
    if physical_equal(entry.node.content, changed.content) ||
      (creating && entry.parent is Some(index) && scope.contains(index)) {
      scope[entry.index] = true
    }
  }
  for reference in doc.references() {
    guard scope.contains(reference.location.index) else { continue }
    if !creating {
      if reference.location.index == reference.owner.index {
        if !attributes.contains(reference.property) {
          continue
        }
      } else if text is None {
        continue
      }
    }
    if reference.text.split_once(":") is Some((prefix, _)) &&
      reference.location.scope.get(prefix.to_owned()) !=
      doc.tree.root.get("targetNamespace") {
      continue
    }
    guard reference.target is Some(target) else {
      raise fail(
        "unresolved-reference",
        "Missing target of " + reference.property,
      )
    }
    guard target.node.uri == @model.bpmn &&
      (
        reference.descriptor.kind == "Element" ||
        doc.registry.is_a(target.kind, reference.descriptor.kind)
      ) else {
      raise invalid_model("Invalid target type for " + reference.property)
    }
  }
}

///|
pub fn create_model_element(
  doc : Document,
  parent : String?,
  path : Array[(String, Int32)],
  element : ModelElement,
) -> Unit raise Failure {
  let (entry, kind) = model_address(doc, parent, path)
  let mut depth = 2
  let mut cursor = entry
  while doc.parent(cursor) is Some(next) {
    depth += 1
    cursor = next
  }
  let (slot, node) = make_model_element(
    doc,
    element,
    kind,
    depth,
    entry.scope,
    Map([]),
  )
  insert_model_child(entry.node, kind, node, slot)
  validate_content(entry.node, kind)
  check_model_references(doc, node, true, Map([]), None)
}

///|
pub fn update_model_element(
  doc : Document,
  id : String?,
  path : Array[(String, Int32)],
  attributes : Map[String, String?],
  text : String?,
) -> Unit raise Failure {
  let (entry, kind) = model_address(doc, id, path)
  guard !attributes.is_empty() || text is Some(_) else {
    raise invalid_model("Expected attributes or text")
  }
  for name, value in attributes {
    let attr = model_attribute(kind, name)
    if attr == "xsd:ID" && entry.id() is Some(_) {
      raise invalid_model("Use renameId to update an existing id")
    }
    match value {
      Some(value) => {
        validate_model_value(attr, value, entry.scope)
        if attr == "xsd:ID" && doc.lookup(value) is Some(_) {
          raise fail("duplicate-id", "Duplicate BPMN id", id=value)
        }
        entry.node.set(name, value)
      }
      None => entry.node.unset(name)
    }
  }
  model_text(entry.node, kind, text, entry.scope)
  validate_content(entry.node, kind)
  check_model_references(doc, entry.node, false, attributes, text)
}

///|
/// Path indexes and destination are relative to siblings with the same tag.
/// Keep intervening elements, comments and mixed content in place.
pub fn edit_sibling(
  doc : Document,
  path : Array[(String, Int32)],
  destination : Int32?,
) -> Unit raise Failure {
  guard !path.is_empty() else {
    raise invalid_model("Cannot move or remove definitions")
  }
  let (entry, _) = model_address(doc, None, path)
  guard doc.parent(entry) is Some(parent) else {
    raise invalid_model("Missing parent")
  }
  let kind = entry_model_kind(doc, parent)
  let slots = []
  let content = parent.node.content
  for i, item in content {
    if item is @tree.Child(node) &&
      node.uri == @model.bpmn &&
      node.name_part == entry.node.name_part {
      slots.push(i)
    }
  }
  let index = path[path.length() - 1].1
  guard index < slots.length() else { raise invalid_model("Missing sibling") }
  if destination is Some(to) {
    guard to >= 0 && to < slots.length() else {
      raise invalid_model("Invalid destination")
    }
    let moved = content[slots[index]]
    let mut cursor = index
    while cursor != to {
      let next = if cursor < to { cursor + 1 } else { cursor - 1 }
      content[slots[cursor]] = content[slots[next]]
      cursor = next
    }
    content[slots[to]] = moved
  } else {
    let removed = Map([])
    removed[entry.index] = true
    for child in doc.entries {
      if child.parent is Some(i) && removed.contains(i) {
        removed[child.index] = true
      }
    }
    for link in doc.references() {
      if !removed.contains(link.location.index) &&
        link.target is Some(t) &&
        removed.contains(t.index) {
        raise invalid_model(
          "Remove dependent references first: " + link.property,
        )
      }
    }
    ignore(content.remove(slots[index]))
  }
  validate_content(parent.node, kind)
  doc.reindex()
}
