///|
priv struct TemplateFieldGraph {
  fields : Array[Json]
  indices : Map[String, Int32]
  parents : Map[Int32, Int32]
  order : Array[Int32]
}

///|
fn binding_address(binding : Binding) -> (String, String, String, String) {
  (binding.group, binding.tag, binding.key, binding.attr)
}

///|
fn template_field_type(property : Json) -> String {
  optional_text(property, "type").unwrap_or(
    if is_generated(property) {
      "Hidden"
    } else {
      ""
    },
  )
}

///|
fn is_generated(property : Json) -> Bool {
  get_text(@schema.get(property, "generatedValue"), "type") == "uuid" &&
  @schema.get(property, "value") is Null
}

///|
fn scalar(value : Json) -> Bool {
  value is (String(_) | Number(_) | True | False)
}

///|
fn template_field_order(template : Json) -> Result[TemplateFieldGraph, String] {
  let fields = @schema.array(@schema.get(template, "properties"))
  let indices : Map[String, Int32] = Map([])
  for i, property in fields {
    if optional_text(property, "id") is Some(key) {
      if indices.contains(key) {
        return Err("Duplicate template property ID " + key)
      }
      indices[key] = i
    }
  }
  let parents : Map[Int32, Int32] = Map([])
  let dependents : Map[Int32, Array[Int32]] = Map([])
  let order = []
  for i, property in fields {
    let condition = @schema.get(property, "condition")
    if condition is Null {
      order.push(i)
    } else {
      let name = get_text(condition, "property")
      guard scalar(@schema.get(condition, "equals")) &&
        condition is Object(metadata) &&
        metadata.length() == 2 else {
        return Err("Template condition requires property and scalar equals")
      }
      guard indices.get(name) is Some(parent) else {
        return Err("Unknown template condition property " + name)
      }
      parents[i] = parent
      let children = dependents.get(parent).unwrap_or([])
      children.push(i)
      dependents[parent] = children
    }
  }
  let mut visited = 0
  while visited < order.length() {
    if dependents.get(order[visited]) is Some(children) {
      order.append(children)
    }
    visited += 1
  }
  if visited != fields.length() {
    return Err("Template property conditions contain a cycle")
  }
  Ok({ fields, indices, parents, order, })
}

///|
fn checked_fields(template : Json) -> TemplateFieldGraph raise Failure {
  if validate_template(template).get(0) is Some(issue) {
    raise @model.Failure::Failure(issue)
  }
  match template_field_order(template) {
    Ok(graph) => graph
    Err(message) => raise fail("invalid-template", message)
  }
}

///|
fn template_version(template : Json) -> String? {
  match @schema.get(template, "version") {
    Null => None
    value => Some(value.stringify())
  }
}

///|
fn template_matches(entry : @model.Entry, template : Json) -> Bool {
  entry.node.get("modelerTemplate", uri=zeebe_uri) ==
  Some(template_id(template)) &&
  entry.node.get("modelerTemplateVersion", uri=zeebe_uri) ==
  template_version(template)
}

///|
fn require_template_match(
  entry : @model.Entry,
  template : Json,
) -> Unit raise Failure {
  if !template_matches(entry, template) {
    raise fail(
      "template-mismatch",
      "Template ID and version must match the applied definition",
      id=id(entry),
    )
  }
}

///|
fn read_binding(entry : @model.Entry, binding : Binding) -> String? {
  if binding.group == "" {
    return entry.node.get(binding.attr)
  }
  let group = own_child(entry.node, @model.bpmn, "extensionElements").bind(node => {
    own_child(node, zeebe_uri, binding.group)
  })
  if binding.tag == "" {
    return group.bind(node => node.get(binding.attr))
  }
  group
  .bind(node => {
    node
    .children()
    .iter()
    .find_first(child => {
      child.uri == zeebe_uri &&
      child.name_part == binding.tag &&
      child.get(binding.key_attr) == Some(binding.key)
    })
  })
  .bind(node => node.get(binding.attr))
}

///|
fn json_value_text(value : Json) -> String {
  match value {
    String(text) => text
    Null => ""
    _ => value.stringify()
  }
}

///|
fn typed_binding_value(property : Json, raw : String?) -> Json {
  guard raw is Some(raw) else { return Json::null() }
  match template_field_type(property) {
    "Boolean" =>
      match raw {
        "true" | "1" => Json::boolean(true)
        "false" | "0" => Json::boolean(false)
        _ => Json::null()
      }
    "Number" => {
      let value = @json.parse(raw) catch { _ => Json::null() }
      if value is Number(_) {
        value
      } else {
        Json::string(raw)
      }
    }
    "Dropdown" => {
      let allowed = @schema.array(@schema.get(property, "choices"))
      allowed
      .iter()
      .find_first(choice => json_value_text(@schema.get(choice, "value")) == raw)
      .map(choice => @schema.get(choice, "value"))
      .unwrap_or(Json::string(raw))
    }
    _ => Json::string(raw)
  }
}

///|
priv struct AppliedField {
  index : Int32
  property : Json
  binding : Binding
  value : Json
}

///|
fn field_active(
  graph : TemplateFieldGraph,
  i : Int32,
  active : Map[Int32, Json],
) -> Bool {
  match graph.parents.get(i) {
    Some(parent) =>
      active.get(parent) ==
      Some(@schema.get(@schema.get(graph.fields[i], "condition"), "equals"))
    None => true
  }
}

///|
fn committed_fields(
  _doc : Document,
  entry : @model.Entry,
  graph : TemplateFieldGraph,
) -> Array[AppliedField] {
  let active = Map([])
  let result = []
  for index in graph.order {
    if !field_active(graph, index, active) {
      continue
    }
    let property = graph.fields[index]
    let binding = parse_binding(property).unwrap()
    let value = typed_binding_value(property, read_binding(entry, binding))
    active[index] = value
    result.push({ index, property, binding, value, })
  }
  result
}

///|
fn valid_uuid(text : String) -> Bool {
  let chars = text.to_array()
  if chars.length() != 36 {
    return false
  }
  for i, ch in chars {
    if [8, 13, 18, 23].contains(i) {
      if ch != '-' {
        return false
      }
    } else if !(('0' <= ch && ch <= '9') ||
      ('a' <= ch && ch <= 'f') ||
      ('A' <= ch && ch <= 'F')) {
      return false
    }
  }
  chars[14] == '4' && "89abAB".contains(chars[19].to_string())
}

///|
fn assigned_fields(
  graph : TemplateFieldGraph,
  retained : Map[Int32, Json],
  generated : Array[String],
) -> Array[AppliedField] raise Failure {
  let active = Map([])
  let result = []
  for index in graph.order {
    if !field_active(graph, index, active) {
      continue
    }
    let property = graph.fields[index]
    let binding = parse_binding(property).unwrap()
    let value = if retained.get(index) is Some(value) {
      value
    } else if is_generated(property) {
      guard generated.get(index) is Some(uuid) && valid_uuid(uuid) else {
        raise fail(
          "missing-generated-value",
          "Provide a UUID v4 for template property " + index.to_string(),
        )
      }
      Json::string(uuid)
    } else {
      @schema.get(property, "value")
    }
    active[index] = value
    result.push({
      index,
      property,
      binding: { ..binding, value: json_value_text(value), },
      value,
    })
  }
  result
}

///|
pub fn unlink_template(entry : @model.Entry) -> Unit raise Failure {
  guard entry.node.get("modelerTemplate", uri=zeebe_uri) is Some(_) else {
    raise fail(
      "no-applied-template",
      "The element has no applied template",
      id=id(entry),
    )
  }
  entry.node.unset("modelerTemplate", uri=zeebe_uri)
  entry.node.unset("modelerTemplateVersion", uri=zeebe_uri)
  entry.node.unset("modelerTemplateIcon", uri=zeebe_uri)
}

///|
pub fn remove_template(
  doc : Document,
  entry : @model.Entry,
  template : Json,
) -> Unit raise Failure {
  let graph = checked_fields(template)
  require_template_match(entry, template)
  for field in committed_fields(doc, entry, graph) {
    edit_binding(doc, entry, field.binding, true)
  }
  unlink_template(entry)
}

///|
#derive(ToJson)
pub struct TemplateField {
  id : String
  label : String
  kind : String
  value : Json
  choices : Array[Json]
}

///|
pub fn template_fields(
  doc : Document,
  entry : @model.Entry,
  template : Json,
) -> Array[TemplateField] raise Failure {
  let graph = checked_fields(template)
  require_template_match(entry, template)
  committed_fields(doc, entry, graph).filter_map(field => {
    let kind = template_field_type(field.property)
    guard optional_text(field.property, "id") is Some(key) &&
      kind != "Hidden" &&
      !is_generated(field.property) else {
      return None
    }
    Some({
      id: key,
      label: optional_text(field.property, "label").unwrap_or(key),
      kind,
      value: field.value,
      choices: @schema.array(@schema.get(field.property, "choices")),
    })
  })
}

///|
fn valid_field_value(property : Json, value : Json) -> Bool {
  let kind = template_field_type(property)
  if @schema.get(@schema.get(property, "constraints"), "notEmpty") is True &&
    json_value_text(value).trim().is_empty() {
    return false
  }
  match kind {
    "Boolean" => value is (True | False)
    "Number" => value is Number(_) || @schema.string(value).has_prefix("=")
    "Dropdown" =>
      @schema.array(@schema.get(property, "choices")).any(c => {
        @schema.get(c, "value") == value
      })
    "String" | "Text" => value is String(_)
    _ => false
  }
}

///|
pub fn set_template_field(
  doc : Document,
  entry : @model.Entry,
  template : Json,
  key : String,
  value : Json,
  generated : Array[String],
) -> Unit raise Failure {
  let graph = checked_fields(template)
  require_template_match(entry, template)
  let before = committed_fields(doc, entry, graph)
  guard graph.indices.get(key) is Some(index) &&
    before.any(field => field.index == index) &&
    !is_generated(graph.fields[index]) &&
    valid_field_value(graph.fields[index], value) else {
    raise fail(
      "invalid-template-field",
      "Choose an active editable template field and a compatible value",
      id=id(entry),
    )
  }
  let retained = Map([])
  for field in before {
    if !(field.value is Null) {
      retained[field.index] = field.value
    }
  }
  retained[index] = value
  let next = assigned_fields(graph, retained, generated)
  let written = Set([])
  for field in next {
    written.insert(field.index)
    if field.index == index || !before.any(old => old.index == field.index) {
      edit_binding(doc, entry, field.binding, false)
    }
  }
  for field in before {
    if !written.contains(field.index) {
      edit_binding(doc, entry, field.binding, true)
    }
  }
}
