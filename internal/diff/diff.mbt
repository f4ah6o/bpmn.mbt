///|
using @di {geometry_entry, label_bounds, read_bounds, waypoint}

///|
using @model_ops {id, own_child}

///|
using @model {type Document}

///|
#derive(ToJson)
pub struct Change {
  id : String
  diagram_id : String?
  property : String
  before : Json
  after : Json
}

///|
#derive(ToJson)
pub struct Diff {
  added : Array[String]
  removed : Array[String]
  semantic : Array[Change]
  geometry : Array[Change]
}

///|
#derive(ToJson)
pub struct GeometryChange {
  id : String
  diagram_id : String
  property : String
  before : Json
  after : Json
  di_kind : String
  di_key : String
  di_id : String?
}

///|
#derive(ToJson)
pub struct DetailedDiff {
  added : Array[String]
  removed : Array[String]
  semantic : Array[Change]
  geometry : Array[GeometryChange]
}

///|
priv struct GeometryRecord {
  kind : String
  authored_id : String?
  properties : Map[String, Json]
}

///|
fn[T : @json.ToJson] to_json(value : T) -> Json {
  @json.ToJson::to_json(value)
}

///|
fn append_property(
  result : Map[String, Json],
  key : String,
  value : Json,
) -> Unit {
  match result.get(key) {
    Some(Array(items)) => items.push(value)
    _ => result[key] = Json::array([value])
  }
}

///|
fn semantic_properties(
  doc : Document,
  entry : @model.Entry,
) -> Map[String, Json] {
  let result = Map([])
  result["$type"] = Json::string(
    if entry.kind == "" {
      entry.node.uri + "#" + entry.node.name_part
    } else {
      entry.kind
    },
  )
  let properties = doc.registry.properties(entry.kind)
  for attribute in entry.node.attributes {
    let declared = properties
      .iter()
      .find_first(fn(p) {
        p.attribute &&
        p.name == attribute.name_part &&
        doc.attribute_uri(entry, p) == attribute.uri
      })
    if declared.map(fn(p) { p.identifier }).unwrap_or(false) ||
      (
        attribute.uri == "http://www.w3.org/2001/XMLSchema-instance" &&
        attribute.name_part == "type" &&
        entry.kind != ""
      ) {
      continue
    }
    let key = "@" +
      (if attribute.uri == "" { "" } else { attribute.uri + "#" }) +
      attribute.name_part
    let value = match declared {
      Some(p) if p.reference => {
        let parts = if p.many {
          attribute.value
          .split(" ")
          .filter_map(fn(v) {
            if v.is_empty() {
              None
            } else {
              Some(v.to_owned())
            }
          })
          .to_array()
        } else {
          [attribute.value.trim().to_owned()]
        }
        Json::string(
          parts
          .map(fn(part) { doc.resolve(entry, part).map(id).unwrap_or(part) })
          .join(" "),
        )
      }
      Some(p) => @model.typed_value(p.kind, attribute.value)
      None => Json::string(attribute.value)
    }
    result[key] = value
  }
  for property in properties {
    if !property.attribute || property.reference || property.identifier {
      continue
    }
    let uri = doc.attribute_uri(entry, property)
    let key = "@" + (if uri == "" { "" } else { uri + "#" }) + property.name
    if property.default_value is Some(value) && !result.contains(key) {
      result[key] = value
    }
  }
  let children = doc.children(entry)
  let mut next = 0
  let mixed = entry.node.uri != @model.bpmn ||
    entry.node.content.any(fn(item) {
      match item {
        @tree.Text(t) | @tree.CData(t) => !t.trim().is_empty()
        _ => false
      }
    })
  let ordered = []
  for content in entry.node.content {
    match content {
      @tree.Child(_) => {
        let child = children[next]
        next += 1
        if geometry_entry(child) {
          continue
        }
        let key = child.property
        let value = if properties.any(fn(p) {
            p.reference &&
            !p.attribute &&
            p.name == child.node.name_part &&
            p.uri == child.node.uri
          }) {
          let reference = child.node.text().trim().to_owned()
          Json::string(
            doc.resolve(child, reference).map(id).unwrap_or(reference),
          )
        } else {
          match child.id() {
            Some(child_id) => Json::string(child_id)
            None => Json::object(semantic_properties(doc, child))
          }
        }
        // Identified elements are compared globally by ID. Owned anonymous
        // content is compared within its property, preserving occurrence order.
        if child.id() is None {
          append_property(result, key, value)
        }
        if mixed {
          ordered.push(Json::array([Json::string(key), value]))
        }
      }
      @tree.Text(text) | @tree.CData(text) if mixed =>
        if ordered.last() is Some(String(previous)) {
          ignore(ordered.pop())
          ordered.push(Json::string(previous + text))
        } else {
          ordered.push(Json::string(text))
        }
      _ => ()
    }
  }
  if mixed && !ordered.is_empty() {
    result["$content"] = Json::array(ordered)
  }
  result
}

///|
fn compare_properties(
  before : Map[String, Json],
  after : Map[String, Json],
  emit : (String, Json, Json) -> Unit,
) -> Unit {
  let keys = before.keys().to_array()
  for key in after.keys() {
    if !before.contains(key) {
      keys.push(key)
    }
  }
  keys.sort()
  for property in keys {
    let a = before.get(property).unwrap_or(Json::null())
    let b = after.get(property).unwrap_or(Json::null())
    if a != b {
      emit(property, a, b)
    }
  }
}

///|
fn semantic_owner(doc : Document, entry : @model.Entry) -> String {
  let mut anchor = doc.parent(entry)
  let parts = [entry.property]
  while anchor is Some(parent) {
    if parent.id() is Some(owner) {
      parts.push(owner)
      break
    }
    if parent.index == 0 {
      break
    }
    parts.push(parent.property)
    anchor = doc.parent(parent)
  }
  parts.rev().join("/")
}

///|
fn geometry_records(doc : Document) -> Map[String, Map[String, GeometryRecord]] {
  let result = Map([])
  for diagram in @di.addressed_diagrams(doc) {
    guard diagram.plane is Some(_) else { continue }
    let records = result.get(diagram.key).unwrap_or(Map([]))
    result[diagram.key] = records
    for item in @di.addressed_entries(doc, diagram) {
      let e = item.entry
      let key = item.key
      let element_id = item.element_id
      let record : Map[String, Json] = Map([])
      if e.kind == "bpmndi:BPMNShape" {
        record["bounds"] = to_json(
          own_child(e.node, @model.dc, "Bounds").bind(read_bounds),
        )
        if e.node.get("isExpanded") is Some(_) {
          record["isExpanded"] = Json::boolean(@di.shape_is_expanded(e))
        }
        for property in ["isHorizontal", "isMarkerVisible"] {
          if e.node.get(property) is Some(value) {
            record[property] = Json::boolean(value == "true" || value == "1")
          }
        }
      } else if e.kind == "bpmndi:BPMNEdge" {
        record["waypoints"] = to_json(e.node.children().filter_map(waypoint))
      }
      if label_bounds(e.node) is Some(bounds) {
        record["labelBounds"] = to_json(bounds)
      }
      fn attrs(node : @model.Entry, prefix : String) -> Unit {
        for a in node.node.attributes {
          if a.uri == "" &&
            ["id", "isExpanded", "isHorizontal", "isMarkerVisible"].contains(
              a.name_part,
            ) {
            continue
          }
          let prop = prefix +
            (if a.uri == "" { "" } else { a.uri + "#" }) +
            a.name_part
          record[prop] = Json::string(
            if a.uri == "" && a.name_part == "bpmnElement" {
              element_id
            } else {
              a.value
            },
          )
        }
      }
      attrs(e, "")
      for child in doc.children(e) {
        if child.kind == "bpmndi:BPMNLabel" || child.kind == "dc:Font" {
          attrs(child, child.kind + "/")
        }
      }
      records[key] = { kind: e.kind, authored_id: e.id(), properties: record, }
    }
  }
  result
}

///|
pub fn diff_detailed(before : Document, after : Document) -> DetailedDiff {
  let added = []
  let removed = []
  let semantic = []
  let geometry = []
  let visited : Map[String, Bool] = Map([])
  let before_xor = xor_index(before)
  let after_xor = xor_index(after)
  for entry in before.entries {
    if geometry_entry(entry) || (entry.index != 0 && entry.id() is None) {
      continue
    }
    let key = id(entry)
    let found = if entry.index == 0 {
      Some(after.entries[0])
    } else {
      after.lookup(key)
    }
    if found is Some(next) && !geometry_entry(next) {
      let old = semantic_properties(before, entry)
      let new = semantic_properties(after, next)
      if entry.index != 0 {
        old["$owner"] = Json::string(semantic_owner(before, entry))
        new["$owner"] = Json::string(semantic_owner(after, next))
      }
      if xor_order(before, before_xor, entry) is Some(a) &&
        xor_order(after, after_xor, next) is Some(b) &&
        before.tree.root.get("targetNamespace").map(xml_token) ==
        after.tree.root.get("targetNamespace").map(xml_token) &&
        a.property == b.property &&
        a.scope == b.scope &&
        a.default_id == b.default_id &&
        a.branches == b.branches &&
        a.order != b.order {
        if a.explicit_order_mask is Some(mask) &&
          b.explicit_order_mask == Some(mask) {
          // Matching masks mean only the prioritized slots were reordered.
          old.remove("outgoing")
          new.remove("outgoing")
        }
        old[a.property] = to_json(a.order)
        new[b.property] = to_json(b.order)
      }
      compare_properties(old, new, fn(property, before, after) {
        semantic.push({ id: key, diagram_id: None, property, before, after, })
      })
      visited[id(next)] = true
    } else {
      removed.push(key)
    }
  }
  for entry in after.entries {
    if entry.index != 0 &&
      entry.id() is Some(key) &&
      !geometry_entry(entry) &&
      !visited.contains(key) {
      added.push(key)
    }
  }
  let first = geometry_records(before)
  let second = geometry_records(after)
  let keys = first.keys().to_array()
  for key in second.keys() {
    if !first.contains(key) {
      keys.push(key)
    }
  }
  keys.sort()
  for key in keys {
    let a = first.get(key).unwrap_or(Map([]))
    let b = second.get(key).unwrap_or(Map([]))
    let ids = a.keys().to_array()
    for entry_id in b.keys() {
      if !a.contains(entry_id) {
        ids.push(entry_id)
      }
    }
    ids.sort()
    for entry_id in ids {
      let old = a.get(entry_id)
      let new = b.get(entry_id)
      let latest = match new {
        Some(record) => record
        None => old.unwrap()
      }
      let display_id = match latest.properties.get("bpmnElement") {
        Some(String(value)) => value
        _ => entry_id
      }
      compare_properties(
        old.map(fn(r) { r.properties }).unwrap_or(Map([])),
        new.map(fn(r) { r.properties }).unwrap_or(Map([])),
        fn(property, before, after) {
          geometry.push({
            id: display_id,
            diagram_id: key,
            property,
            before,
            after,
            di_kind: latest.kind,
            di_key: entry_id,
            di_id: latest.authored_id,
          })
        },
      )
    }
  }
  { added, removed, semantic, geometry, }
}

///|
pub fn diff(before : Document, after : Document) -> Diff {
  let details = diff_detailed(before, after)
  {
    added: details.added,
    removed: details.removed,
    semantic: details.semantic,
    geometry: details.geometry.map(fn(change) {
      {
        id: change.id,
        diagram_id: Some(change.diagram_id),
        property: change.property,
        before: change.before,
        after: change.after,
      }
    }),
  }
}

///|
/// Each record is prefixed with a space (context), '-' or '+'.
/// Keep the original carriage returns and the final empty line.
pub fn diff_xml(before : String, after : String) -> Array[String] {
  let a = before.split("\n").to_array()
  let b = after.split("\n").to_array()
  let lines = []
  // Match unique common lines in increasing order, recursively refining gaps.
  fn visit(left : Int32, end : Int32, right : Int32, stop : Int32) -> Unit {
    let mut i = left
    let mut j = right
    while i < end && j < stop && a[i] == b[j] {
      lines.push(" " + a[i].to_owned())
      i += 1
      j += 1
    }
    let mut n = end
    let mut m = stop
    while i < n && j < m && a[n - 1] == b[m - 1] {
      n -= 1
      m -= 1
    }
    let positions : Map[String, Int32] = Map([])
    for k in j..<m {
      let key = b[k].to_owned()
      positions[key] = if positions.contains(key) { -1 } else { k }
    }
    let mid = i + (n - i) / 2
    let mut anchor = None
    for distance in 0..<(n - i) {
      for k in [mid - distance, mid + distance] {
        if k >= i &&
          k < n &&
          positions.get(a[k].to_owned()) is Some(p) &&
          p >= 0 {
          anchor = Some((k, p))
          break
        }
      }
      if anchor is Some(_) {
        break
      }
    }
    match anchor {
      Some((k, p)) => {
        visit(i, k, j, p)
        lines.push(" " + a[k].to_owned())
        visit(k + 1, n, p + 1, m)
      }
      None => {
        for k in i..<n {
          lines.push("-" + a[k].to_owned())
        }
        for k in j..<m {
          lines.push("+" + b[k].to_owned())
        }
      }
    }
    for k in n..<end {
      lines.push(" " + a[k].to_owned())
    }
  }
  visit(0, a.length(), 0, b.length())
  lines
}
