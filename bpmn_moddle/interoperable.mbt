///|
/// Serialize an export copy with interoperable references and BoundaryEvent cancelActivity.
pub fn stringify_interoperable(document : Document) -> String raise Failure {
  let copy = interoperable_reference_copy(document, false)
  normalize_boundary_cancel_activity(copy)
  stringify(copy)
}

///|
/// Rebase local BPMN and DI references for clipboard paste, retaining authored booleans.
pub fn stringify_clipboard_references(
  document : Document,
) -> String raise Failure {
  stringify(interoperable_reference_copy(document, false))
}

///|
/// Serialize preview-layout references while preserving documentation and authored booleans.
pub fn stringify_interoperable_preserving_documentation(
  document : Document,
) -> String raise Failure {
  stringify(interoperable_reference_copy(document, true))
}

///|
fn interoperable_reference_copy(
  document : Document,
  preserve_documentation : Bool,
) -> Document raise Failure {
  let copy = document.copy()
  let duplicate_ids : Set[String] = Set([])
  for issue in copy.diagnostics {
    if issue.code == "duplicate-id" && issue.element_id is Some(id) {
      duplicate_ids.insert(id)
    }
  }
  let standard : Array[Bool] = []
  for entry in copy.entries {
    let is_documentation = entry.node.uri == bpmn &&
      entry.node.name_part == "documentation"
    let in_model = [bpmn, bpmndi, dc, di].contains(entry.node.uri) &&
      entry.node.name_part != "extensionElements" &&
      !(preserve_documentation && is_documentation) &&
      entry.parent.map(fn(i) { standard[i] }).unwrap_or(true)
    standard.push(in_model)
    if !in_model {
      continue
    }
    for property in copy.registry.properties(entry.kind) {
      if !property.reference || ![bpmn, bpmndi, di].contains(property.uri) {
        continue
      }
      if property.attribute {
        let uri = attr_uri(copy.registry, entry.kind, property)
        if entry.node.get(property.name, uri~) is Some(value) {
          let result = interoperable_attribute(
            copy,
            entry,
            value,
            property.many,
            duplicate_ids,
          )
          if result != value {
            entry.node.set(property.name, result, uri~)
          }
        }
      } else {
        for child in copy.children(entry) {
          if child.node.uri == property.uri &&
            child.node.name_part == property.name {
            interoperable_child(copy, child, duplicate_ids)
          }
        }
      }
    }
  }
  copy
}

///|
fn interoperable_id(
  doc : Document,
  entry : Entry,
  token : String,
  duplicate_ids : Set[String],
) -> String? {
  if token.split_once(":") is Some((prefix, suffix)) &&
    (prefix.is_empty() || suffix.contains(":")) {
    return None
  }
  guard reference_target(doc, entry, token) is Some(target) &&
    target.id() is Some(id) &&
    valid_id(id) &&
    !duplicate_ids.contains(id) else {
    return None
  }
  Some(id)
}

///|
fn xml_space(ch : Char) -> Bool {
  ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r'
}

///|
fn reference_span(chars : Array[Char]) -> (Int32, Int32) {
  let mut start = 0
  let mut end = chars.length()
  while start < end && xml_space(chars[start]) {
    start += 1
  }
  while end > start && xml_space(chars[end - 1]) {
    end -= 1
  }
  (start, end)
}

///|
fn interoperable_attribute(
  doc : Document,
  entry : Entry,
  value : String,
  many : Bool,
  duplicate_ids : Set[String],
) -> String {
  let chars = value.to_array()
  let out = StringBuilder()
  if !many {
    let (start, end) = reference_span(chars)
    let token = String::from_array(chars[start:end])
    return interoperable_id(doc, entry, token, duplicate_ids).unwrap_or(value)
  }
  let resolved = []
  let mut all_resolved = true
  let mut start = 0
  while start < chars.length() {
    if xml_space(chars[start]) {
      out.write_char(chars[start])
      start += 1
      continue
    }
    let mut end = start + 1
    while end < chars.length() && !xml_space(chars[end]) {
      end += 1
    }
    let token = String::from_array(chars[start:end])
    match interoperable_id(doc, entry, token, duplicate_ids) {
      Some(id) => {
        resolved.push(id)
        out.write_string(id)
      }
      None => {
        all_resolved = false
        out.write_string(token)
      }
    }
    start = end
  }
  if all_resolved && !resolved.is_empty() {
    resolved.join(" ")
  } else {
    out.to_string()
  }
}

///|
fn interoperable_child(
  doc : Document,
  entry : Entry,
  duplicate_ids : Set[String],
) -> Unit {
  let body = entry.node.text().to_array()
  let (left, end) = reference_span(body)
  let token = body[left:end]
  guard interoperable_id(doc, entry, String::from_array(token), duplicate_ids)
    is Some(id) else {
    return
  }
  let start = end - id.to_array().length()
  let mut offset = 0
  for index, fragment in entry.node.content {
    let chars = match fragment {
      @tree.Text(text) | @tree.CData(text) => text.to_array()
      _ => continue
    }
    let left = (start - offset).max(0).min(chars.length())
    let right = (end - offset).max(left).min(chars.length())
    offset += chars.length()
    if left == 0 && right == chars.length() {
      continue
    }
    let text = String::from_array(chars[left:right])
    entry.node.content[index] = if fragment is @tree.CData(_) {
      @tree.CData(text)
    } else {
      @tree.Text(text)
    }
  }
}
