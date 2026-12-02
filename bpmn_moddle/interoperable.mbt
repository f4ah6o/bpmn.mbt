///|
/// Serialize a copy with local, qualified BPMN and DI references written as IDs.
pub fn stringify_interoperable(document : Document) -> String raise Failure {
  let copy = document.copy()
  let duplicate_ids : Set[String] = Set([])
  for issue in copy.diagnostics {
    if issue.code == "duplicate-id" && issue.element_id is Some(id) {
      duplicate_ids.insert(id)
    }
  }
  let standard : Array[Bool] = []
  for entry in copy.entries {
    let in_model = [bpmn, bpmndi, dc, di].contains(entry.node.uri) &&
      entry.node.name_part != "extensionElements" &&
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
  stringify(copy)
}

///|
fn local_prefix_length(
  doc : Document,
  entry : Entry,
  token : String,
  duplicate_ids : Set[String],
) -> Int32 {
  guard token.split_once(":") is Some((prefix, suffix)) &&
    !prefix.is_empty() &&
    !suffix.contains(":") &&
    reference_target(doc, entry, token) is Some(target) &&
    target.id() is Some(id) &&
    !duplicate_ids.contains(id) else {
    return 0
  }
  prefix.to_owned().to_array().length() + 1
}

///|
fn xml_space(ch : Char) -> Bool {
  ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r'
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
    let trimmed = value.trim().to_owned()
    let drop = local_prefix_length(doc, entry, trimmed, duplicate_ids)
    if drop == 0 {
      return value
    }
    let start = chars.length() -
      value.trim_start().to_owned().to_array().length()
    return String::from_array(chars[:start]) +
      String::from_array(chars[start + drop:])
  }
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
    let drop = local_prefix_length(doc, entry, token, duplicate_ids)
    out.write_string(String::from_array(chars[start + drop:end]))
    start = end
  }
  out.to_string()
}

///|
fn interoperable_child(
  doc : Document,
  entry : Entry,
  duplicate_ids : Set[String],
) -> Unit {
  let body = entry.node.text()
  let token = body.trim().to_owned()
  let drop = local_prefix_length(doc, entry, token, duplicate_ids)
  if drop == 0 {
    return
  }
  let start = body.to_array().length() -
    body.trim_start().to_owned().to_array().length()
  let mut offset = 0
  for index, fragment in entry.node.content {
    let chars = match fragment {
      @tree.Text(text) | @tree.CData(text) => text.to_array()
      _ => continue
    }
    let left = (start - offset).max(0)
    let right = chars.length().min(start + drop - offset)
    offset += chars.length()
    if left < right {
      let text = String::from_array(chars[:left]) +
        String::from_array(chars[right:])
      entry.node.content[index] = if fragment is @tree.CData(_) {
        @tree.CData(text)
      } else {
        @tree.Text(text)
      }
    }
  }
}
