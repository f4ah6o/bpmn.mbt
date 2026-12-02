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
fn[T : @json.ToJson] to_json(value : T) -> Json {
  @json.ToJson::to_json(value)
}

///|
fn geometry_entry(entry : @model.Entry) -> Bool {
  [@model.bpmndi, @model.dc, @model.di].contains(entry.node.uri)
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
  id : String,
  diagram_id : String?,
  before : Map[String, Json],
  after : Map[String, Json],
  result : Array[Change],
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
      result.push({ id, diagram_id, property, before: a, after: b, })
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
fn geometry_records(
  doc : Document,
) -> Map[String, Map[String, Map[String, Json]]] {
  let result = Map([])
  for diagram in diagrams(doc) {
    guard doc
      .children(diagram)
      .iter()
      .find_first(fn(e) { e.kind == "bpmndi:BPMNPlane" })
      is Some(plane) else {
      continue
    }
    let root_id = node_ref(doc, plane, "bpmnElement")
    let key = if id(diagram) == "" { root_id } else { id(diagram) }
    let records = result.get(key).unwrap_or(Map([]))
    result[key] = records
    for e in doc.children(plane) {
      let element_id = node_ref(doc, e, "bpmnElement")
      if element_id == "" {
        continue
      }
      let record : Map[String, Json] = Map([])
      if e.kind == "bpmndi:BPMNShape" {
        record["bounds"] = to_json(
          own_child(e.node, @model.dc, "Bounds").bind(read_bounds),
        )
        for property in ["isExpanded", "isHorizontal", "isMarkerVisible"] {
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
      if !record.is_empty() {
        records[element_id] = record
      }
    }
  }
  result
}

///|
pub fn diff(before : Document, after : Document) -> Diff {
  let added = []
  let removed = []
  let semantic = []
  let geometry = []
  let visited : Map[String, Bool] = Map([])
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
      compare_properties(key, None, old, new, semantic)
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
      compare_properties(
        entry_id,
        Some(key),
        a.get(entry_id).unwrap_or(Map([])),
        b.get(entry_id).unwrap_or(Map([])),
        geometry,
      )
    }
  }
  { added, removed, semantic, geometry, }
}
