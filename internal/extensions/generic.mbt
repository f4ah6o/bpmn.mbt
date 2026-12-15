///|
/// Change one direct extension by expanded XML name. Attribute updates are
/// patches: sibling extensions, nested markup and unspecified attributes survive.
/// Repeated siblings require a more specific selector and must not be guessed.
pub fn edit_extension_element(
  doc : Document,
  entry : @model.Entry,
  ns_uri : String,
  element : String,
  prefix : String,
  attributes : Map[String, String]?,
) -> Bool raise Failure {
  let owner = id(entry)
  guard entry.node.uri == @model.bpmn && is_a(doc, entry, "BaseElement") else {
    raise fail(
      "invalid-extension-owner",
      "Extensions require a BPMN BaseElement",
      id=owner,
    )
  }
  guard ns_uri != "" &&
    !ns_uri.to_array().any(fn(c) { c.to_int() <= 32 }) &&
    ![
      @model.bpmn, @model.bpmndi, @model.di, @model.dc, "http://www.w3.org/2000/xmlns/",
      "http://www.w3.org/XML/1998/namespace", "http://www.w3.org/2001/XMLSchema-instance",
    ].contains(ns_uri) &&
    @model.valid_id(element) &&
    @model.valid_id(prefix) &&
    !prefix.to_lower().has_prefix("xml") else {
    raise fail(
      "invalid-extension",
      "Use a custom namespace, local name and nonreserved prefix",
      id=owner,
    )
  }
  let containers = entry.node
    .children()
    .filter(fn(c) { c.uri == @model.bpmn && c.name_part == "extensionElements" })
  guard containers.length() <= 1 else {
    raise fail("ambiguous-extension", "Multiple extension containers", id=owner)
  }
  fn matches(c : @tree.Element) -> Bool {
    c.uri == ns_uri && c.name_part == element
  }
  let existing = match containers.get(0) {
    None => []
    Some(container) => container.children().filter(matches)
  }
  guard existing.length() <= 1 else {
    raise fail(
      "ambiguous-extension",
      "Multiple matching extension elements",
      id=owner,
    )
  }
  guard attributes is Some(values) else {
    if existing.is_empty() {
      return false
    }
    let container = containers[0]
    remove_children(container, matches)
    if container.content.is_empty() && container.attributes.is_empty() {
      remove_children(entry.node, fn(c) {
        c.uri == @model.bpmn && c.name_part == "extensionElements"
      })
    }
    return true
  }
  for key, _ in values {
    guard @model.valid_id(key) && key != "xmlns" else {
      raise fail(
        "invalid-extension",
        "Use unqualified XML attribute names",
        id=owner,
      )
    }
  }
  let target = match existing.get(0) {
    Some(child) => child
    None => {
      let child = @tree.Element::new(
        element,
        ns_uri,
        vendor_prefix(doc, prefix, ns_uri),
      )
      extension_container(entry).append(child)
      child
    }
  }
  let mut changed = existing.is_empty()
  for key, value in values {
    if target.get(key) != Some(value) {
      target.set(key, value)
      changed = true
    }
  }
  changed
}
