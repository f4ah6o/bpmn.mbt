///|
using @model_ops {
  fail,
  id,
  is_a,
  kind,
  model_node,
  own_child,
  remove_children,
  required,
}

///|
using @model {type Diagnostic, type Document, type Failure}

///|
let zeebe_uri = "http://camunda.org/schema/zeebe/1.0"

///|
let camunda_uri = "http://camunda.org/schema/1.0/bpmn"

///|
#derive(ToJson)
pub struct PropertyField {
  key : String
  value : String
  kind : String
  condition_edit : String?
}

///|
fn get_text(value : Json, key : String) -> String {
  @schema.string(@schema.get(value, key))
}

///|
fn vendor_prefix(doc : Document, preferred : String, uri : String) -> String {
  let mut candidate = preferred
  let mut suffix = 2
  while doc.entries.any(fn(e) {
          e.scope
          .get(candidate)
          .map(fn(bound) { bound != uri })
          .unwrap_or(false)
        }) {
    candidate = preferred + suffix.to_string()
    suffix += 1
  }
  candidate
}

///|
fn extension_node(doc : Document, tag : String) -> @tree.Element {
  @tree.Element::new(tag, zeebe_uri, vendor_prefix(doc, "zeebe", zeebe_uri))
}

///|
fn extension_container(entry : @model.Entry) -> @tree.Element {
  if own_child(entry.node, @model.bpmn, "extensionElements") is Some(existing) {
    return existing
  }
  let node = model_node("extensionElements")
  let index = entry.node.content
    .search_by(fn(item) {
      match item {
        @tree.Child(child) if child.uri == @model.bpmn =>
          child.name_part != "documentation"
        @tree.Child(_) => true
        _ => false
      }
    })
    .unwrap_or(entry.node.content.length())
  entry.node.content.insert(index, @tree.Child(node))
  node
}

///|
fn extension_group(
  doc : Document,
  container : @tree.Element,
  name : String,
) -> @tree.Element {
  if own_child(container, zeebe_uri, name) is Some(existing) {
    return existing
  }
  let group = extension_node(doc, name)
  container.append(group)
  group
}

///|
fn common_properties(
  doc : Document,
  entry : @model.Entry,
) -> Array[(String, String, String, String)] {
  let allowed = [
    "name", "isExecutable", "isForCompensation", "isInterrupting", "cancelActivity",
    "triggeredByEvent", "implementation", "scriptFormat", "associationDirection",
    "asyncBefore", "asyncAfter", "exclusive", "assignee", "candidateUsers", "candidateGroups",
    "dueDate", "priority", "class", "delegateExpression", "expression", "topic",
    "type",
  ]
  let fields = []
  for property in doc.registry.properties(entry.kind) {
    if !property.attribute ||
      property.reference ||
      !allowed.contains(property.name) {
      continue
    }
    let uri = if property.uri == camunda_uri {
      camunda_uri
    } else if property.uri == @model.bpmn {
      ""
    } else {
      continue
    }
    let key = if uri == "" { property.name } else { "camunda:" + property.name }
    fields.push((key, property.name, uri, property.kind))
  }
  fields
}

///|
pub fn properties(
  doc : Document,
  element_id : String,
) -> Array[PropertyField] raise Failure {
  let entry = required(doc, element_id)
  let result = common_properties(doc, entry).map(fn(field) {
    let (key, name, uri, kind) = field
    let value = entry.node
      .get(name, uri~)
      .unwrap_or(
        doc
        .attribute(entry, name)
        .map(fn(j) {
          match j {
            String(value) => value
            _ => j.stringify()
          }
        })
        .unwrap_or(""),
      )
    { key, kind, value, condition_edit: None, }
  })
  if editable_documentation(doc, entry) is Some((existing, _)) {
    result.push({
      key: "documentation",
      kind: "Text",
      value: existing.map(node => node.text()).unwrap_or(""),
      condition_edit: None,
    })
  }
  if kind(entry, "SequenceFlow") {
    let expressions = condition_expressions(entry)
    let condition_edit = if @modeling.is_exclusive_gateway_default(doc, entry) {
      Some(
        match expressions {
          [node] if can_clear_condition(entry, node) => "clear-only"
          _ => "locked"
        },
      )
    } else {
      None
    }
    result.push({
      key: "conditionExpression",
      kind: "Expression",
      value: expressions.get(0).map(node => node.text()).unwrap_or(""),
      condition_edit,
    })
  }
  if kind(entry, "ServiceTask") ||
    kind(entry, "SendTask") ||
    kind(entry, "BusinessRuleTask") ||
    kind(entry, "ScriptTask") {
    let task = own_child(entry.node, @model.bpmn, "extensionElements").bind(fn(
      n,
    ) {
      own_child(n, zeebe_uri, "taskDefinition")
    })
    for name in ["type", "retries"] {
      result.push({
        key: "zeebe:taskDefinition:" + name,
        kind: "String",
        value: task.bind(fn(n) { n.get(name) }).unwrap_or(""),
        condition_edit: None,
      })
    }
  }
  result
}

///|
pub fn set_property(
  doc : Document,
  entry : @model.Entry,
  key : String,
  value : String,
) -> Bool raise Failure {
  if key == "documentation" {
    guard editable_documentation(doc, entry) is Some((existing, format)) else {
      raise fail(
        "unsupported-property",
        "Property cannot be edited: " + key,
        id=id(entry),
      )
    }
    return set_documentation(doc, entry, existing, format, value)
  }
  if key == "conditionExpression" && kind(entry, "SequenceFlow") {
    set_condition(doc, entry, value)
    return true
  }
  for field in common_properties(doc, entry) {
    let (candidate, name, uri, kind) = field
    if candidate != key {
      continue
    }
    if kind == "Boolean" && !["true", "false", ""].contains(value) {
      raise fail(
        "invalid-property",
        "Boolean properties accept true or false",
        id=id(entry),
      )
    }
    if value == "" && kind != "String" {
      entry.node.unset(name, uri~)
    } else {
      entry.node.set(
        name,
        value,
        uri~,
        prefix=if uri == "" { "" } else { vendor_prefix(doc, "camunda", uri) },
      )
    }
    return true
  }
  if ["zeebe:taskDefinition:type", "zeebe:taskDefinition:retries"].contains(key) &&
    properties(doc, id(entry)).any(fn(field) { field.key == key }) {
    let group = extension_group(
      doc,
      extension_container(entry),
      "taskDefinition",
    )
    group.set(if key.has_suffix(":type") { "type" } else { "retries" }, value)
    return true
  }
  raise fail(
    "unsupported-property",
    "Property cannot be edited: " + key,
    id=id(entry),
  )
}

///|
fn is_plain_text_documentation(
  node : @tree.Element,
  format : (String, Bool),
) -> Bool {
  let (uri, default_plain) = format
  // A same-local-name attribute outside the resolved QName leaves the format unclear.
  match node.attributes.filter(attr => attr.name_part == "textFormat") {
    [] => default_plain
    [attr] => attr.uri == uri && attr.value == "text/plain"
    _ => false
  }
}

///|
fn editable_documentation(
  doc : Document,
  entry : @model.Entry,
) -> (@tree.Element?, (String, Bool))? {
  guard @model.has_standard_user_task_type(doc, entry) &&
    @model.has_standard_flow_scope(doc, entry) &&
    doc.documentation_format() is Some(format) else {
    return None
  }
  let documents = doc
    .children(entry)
    .filter(child => {
      child.node.uri == @model.bpmn && child.node.name_part == "documentation"
    })
  match documents {
    [] => Some((None, format))
    [child] if child.kind == "bpmn:Documentation" &&
      child.property == "documentation" &&
      child.accepts_bpmn_schema_type("Documentation") &&
      is_plain_text_documentation(child.node, format) &&
      child.node.content.all(item => {
        match item {
          @tree.Text(_) | @tree.CData(_) | @tree.Comment(_) => true
          _ => false
        }
      }) => Some((Some(child.node), format))
    _ => None
  }
}

///|
fn set_documentation(
  doc : Document,
  entry : @model.Entry,
  existing : @tree.Element?,
  format : (String, Bool),
  value : String,
) -> Bool raise Failure {
  if existing.map(node => node.text()).unwrap_or("") == value {
    return false
  }
  if existing is Some(node) {
    // Replace the text at its first position and retain the authored comments.
    let mut written = false
    for index, item in node.content {
      if item is @tree.Text(_) || item is @tree.CData(_) {
        node.content[index] = @tree.Text(if written { "" } else { value })
        written = true
      }
    }
    if !written {
      node.content.push(@tree.Text(value))
    }
  } else {
    // The task's new child would be one level deeper than the task.
    for owner = doc.parent(entry), depth = 1 {
      if depth >= @tree.max_element_depth {
        raise fail(
          "invalid-xml",
          "XML nesting exceeds \{@tree.max_element_depth} elements",
          id=id(entry),
        )
      }
      guard owner is Some(parent) else { break }
      continue doc.parent(parent), depth + 1
    }
    // Use the task's in-scope namespace spelling for the new direct child.
    let qualified = match entry.node.qualified.split_once(":") {
      Some((prefix, _)) => prefix.to_owned() + ":documentation"
      None => "documentation"
    }
    let node = { ..model_node("documentation"), qualified, declarations: {}, }
    let (uri, default_plain) = format
    if !default_plain {
      let prefix = if uri == "" {
        ""
      } else {
        entry.scope
        .to_array()
        .iter()
        .find_first(binding => {
          let (prefix, bound) = binding
          prefix != "" && bound == uri
        })
        .map(binding => binding.0)
        .unwrap_or(vendor_prefix(doc, "format", uri))
      }
      node.set("textFormat", "text/plain", uri~, prefix~)
    }
    node.set_text(value)
    // BaseElement documentation precedes the other element children.
    let index = entry.node.content
      .search_by(item => item is @tree.Child(_))
      .unwrap_or(entry.node.content.length())
    entry.node.content.insert(index, @tree.Child(node))
  }
  true
}

///|
fn condition_expressions(entry : @model.Entry) -> Array[@tree.Element] {
  entry.node
  .children()
  .filter(node => {
    node.uri == @model.bpmn && node.name_part == "conditionExpression"
  })
}

///|
fn can_clear_condition(entry : @model.Entry, node : @tree.Element) -> Bool {
  guard node.content.all(item => item is @tree.Text(_)) else { return false }
  if node.attributes.is_empty() {
    return !node.declarations.values().any(uri => uri != @model.bpmn)
  }
  guard entry.node.uri == @model.bpmn &&
    entry.node.name_part == "sequenceFlow" &&
    node.declarations.is_empty() &&
    node.attributes is [attr] &&
    attr.uri == "http://www.w3.org/2001/XMLSchema-instance" &&
    attr.name_part == "type" &&
    attr.value.trim(chars=" \t\r\n").split_once(":")
    is Some((prefix, "tFormalExpression")) else {
    return false
  }
  // There are no declarations on the expression, so its QName uses the flow's scope.
  let prefix = prefix.to_owned()
  @model.valid_id(prefix) && entry.scope.get(prefix) == Some(@model.bpmn)
}

///|
fn set_condition(
  doc : Document,
  entry : @model.Entry,
  value : String,
) -> Unit raise Failure {
  let expressions = condition_expressions(entry)
  if expressions.length() > 1 {
    raise fail(
      "ambiguous-condition",
      "The sequence flow has multiple condition expressions",
      id=id(entry),
    )
  }
  let existing = expressions.get(0)
  if value != "" &&
    existing.map(node => node.text()) != Some(value) &&
    @modeling.is_exclusive_gateway_default(doc, entry) {
    raise fail(
      "conditioned-default-flow",
      "Change or clear the gateway's default flow before adding or editing a condition",
      id=id(entry),
    )
  }
  if existing is Some(node) {
    if value == "" {
      if !can_clear_condition(entry, node) {
        raise fail(
          "decorated-condition",
          "Clearing would remove authored expression content",
          id=id(entry),
        )
      }
      remove_children(entry.node, child => {
        physical_equal(node.content, child.content)
      })
    } else if value != node.text() {
      let mut written = false
      for index, content in node.content {
        match content {
          @tree.Text(_) | @tree.CData(_) => {
            let text = if written { "" } else { value }
            node.content[index] = if content is @tree.CData(_) &&
              !text.contains("]]>") {
              @tree.CData(text)
            } else {
              @tree.Text(text)
            }
            written = true
          }
          _ => ()
        }
      }
      if !written {
        node.content.push(@tree.Text(value))
      }
    }
  } else if value != "" {
    let condition = model_node("conditionExpression")
    condition.set_text(value)
    entry.node.append(condition)
  }
}

///|
priv struct Binding {
  group : String
  tag : String
  key_attr : String
  key : String
  attr : String
  value : String
}

///|
fn parse_binding(property : Json) -> Binding? {
  let binding = @schema.get(property, "binding")
  let value_json = @schema.get(property, "value")
  let value = match value_json {
    String(value) => value
    True | False | Number(_) => value_json.stringify()
    Null => ""
    _ => return None
  }
  let binding_type = get_text(binding, "type")
  let name = get_text(binding, "name")
  let property = get_text(binding, "property")
  let binding_attr = if property == "" { name } else { property }
  let (group, tag, key_attr, key, attr) = match binding_type {
    "property" => ("", "", "", "", name)
    "zeebe:taskDefinition:type" => ("taskDefinition", "", "", "", "type")
    "zeebe:taskDefinition" => ("taskDefinition", "", "", "", binding_attr)
    "zeebe:calledElement" => ("calledElement", "", "", "", binding_attr)
    "zeebe:subscription" => ("subscription", "", "", "", binding_attr)
    "zeebe:formDefinition" => ("formDefinition", "", "", "", binding_attr)
    "zeebe:assignmentDefinition" =>
      ("assignmentDefinition", "", "", "", binding_attr)
    "zeebe:priorityDefinition" =>
      ("priorityDefinition", "", "", "", binding_attr)
    "zeebe:jobPriorityDefinition" =>
      ("jobPriorityDefinition", "", "", "", binding_attr)
    "zeebe:calledDecision" => ("calledDecision", "", "", "", binding_attr)
    "zeebe:script" => ("script", "", "", "", binding_attr)
    "zeebe:taskHeader" =>
      ("taskHeaders", "header", "key", get_text(binding, "key"), "value")
    "zeebe:property" => ("properties", "property", "name", name, "value")
    "zeebe:input" =>
      (
        "ioMapping",
        "input",
        "target",
        @model_ops.first_some(
          optional_text(binding, "target"),
          optional_text(binding, "name"),
        ).unwrap_or(""),
        "source",
      )
    "zeebe:output" =>
      ("ioMapping", "output", "source", get_text(binding, "source"), "target")
    _ => return None
  }
  if attr == "" || (tag != "" && key == "") {
    return None
  }
  Some({ group, tag, key_attr, key, attr, value, })
}

///|
fn optional_text(value : Json, key : String) -> String? {
  match @schema.get(value, key) {
    String(text) if text != "" => Some(text)
    _ => None
  }
}

///|
fn template_id(template : Json) -> String {
  get_text(template, "id")
}

///|
pub fn validate_template(template : Json) -> Array[Diagnostic] {
  let issues = []
  let add = fn(message) {
    issues.push(@model.diagnostic("invalid-template", message))
  }
  if template_id(template).trim().is_empty() {
    add("Template requires an ID")
  }
  if get_text(template, "name").trim().is_empty() {
    add("Template requires a name")
  }
  if !(@schema.get(template, "appliesTo") is Array(types) &&
    !types.is_empty() &&
    types.all(fn(v) { @schema.string(v).has_prefix("bpmn:") })) {
    add("Template requires BPMN types in appliesTo")
  }
  if @schema.get(template, "version") is Number(version, ..) {
    if version < 0 || version != version.floor() {
      add("Template version must be a non-negative integer")
    }
  } else if !(@schema.get(template, "version") is Null) {
    add("Template version must be an integer")
  }
  let element_type = @schema.get(template, "elementType")
  if !(element_type is Null) &&
    !get_text(element_type, "value").has_prefix("bpmn:") {
    add("Template elementType requires a BPMN type")
  }
  let seen : Map[String, Bool] = Map([])
  if @schema.get(template, "properties") is Array(fields) {
    for index, property in fields {
      let field_type = template_field_type(property)
      let field_value = @schema.get(property, "value")
      if !["String", "Text", "Hidden", "Dropdown", "Boolean", "Number"].contains(
          field_type,
        ) {
        add("Unsupported template field type at property " + index.to_string())
      }
      let generator = @schema.get(property, "generatedValue")
      if !(generator is Null) &&
        (
          get_text(generator, "type") != "uuid" ||
          !["Hidden", "Text", "String"].contains(field_type)
        ) {
        add(
          "UUID generation requires a supported string field at property " +
          index.to_string(),
        )
      }
      if field_type == "Boolean" &&
        !(field_value is True || field_value is False || field_value is Null) {
        add("Expected a boolean at property " + index.to_string())
      }
      if field_type == "Number" &&
        !(field_value is Number(_) ||
        field_value is Null ||
        get_text(property, "value").has_prefix("=")) {
        add(
          "Expected a number or FEEL expression at property " +
          index.to_string(),
        )
      }
      if field_type == "Dropdown" {
        let choices = @schema.array(@schema.get(property, "choices"))
        if choices.is_empty() ||
          (
            !(field_value is Null) &&
            !choices.any(fn(choice) {
              @schema.get(choice, "value") == field_value
            })
          ) {
          add("Invalid dropdown value at property " + index.to_string())
        }
      }
      if parse_binding(property) is Some(binding) {
        let key = [binding.group, binding.tag, binding.key, binding.attr].join(
          ":",
        )
        if seen.contains(key) {
          add("Duplicate binding at property " + index.to_string())
        }
        seen[key] = true
        if binding.group == "" {
          if !@model.valid_id(binding.attr) ||
            [
              "id", "sourceRef", "targetRef", "attachedToRef", "default", "processRef",
            ].contains(binding.attr) {
            add("Unsupported BPMN property binding " + binding.attr)
          }
        } else {
          let supported = match binding.group {
            "taskDefinition" => ["type", "retries"]
            "calledElement" =>
              [
                "processId", "propagateAllChildVariables", "propagateAllParentVariables",
                "bindingType", "versionTag",
              ]
            "subscription" => ["correlationKey"]
            "formDefinition" =>
              [
                "formId", "formKey", "externalReference", "bindingType", "versionTag",
              ]
            "script" => ["expression", "resultVariable"]
            "calledDecision" =>
              ["decisionId", "resultVariable", "bindingType", "versionTag"]
            "assignmentDefinition" =>
              ["assignee", "candidateUsers", "candidateGroups"]
            "priorityDefinition" | "jobPriorityDefinition" => ["priority"]
            _ => ["value", "source", "target"]
          }
          if !supported.contains(binding.attr) {
            add("Unsupported Zeebe property binding " + binding.attr)
          }
        }
        let constraints = @schema.get(property, "constraints")
        if @schema.get(constraints, "notEmpty") is True &&
          !is_generated(property) &&
          binding.value.trim().is_empty() {
          add("Required value missing at property " + index.to_string())
        }
      } else {
        add("Unsupported or malformed binding at property " + index.to_string())
      }
    }
  } else {
    add("Template requires a properties array")
  }
  if template_field_order(template) is Err(message) {
    add(message)
  }
  issues
}

///|
fn edit_binding(
  doc : Document,
  entry : @model.Entry,
  binding : Binding,
  remove : Bool,
) -> Unit raise Failure {
  if binding.group == "" {
    let fields = doc.registry.properties(entry.kind)
    if !fields.any(fn(p) {
        p.attribute &&
        !p.reference &&
        p.uri == @model.bpmn &&
        p.name == binding.attr
      }) {
      raise fail(
        "invalid-template-property",
        "BPMN type does not declare property " + binding.attr,
        id=id(entry),
      )
    }
    if remove {
      entry.node.unset(binding.attr)
    } else {
      entry.node.set(binding.attr, binding.value)
    }
    return
  }
  let container = if remove {
    guard own_child(entry.node, @model.bpmn, "extensionElements")
      is Some(container) else {
      return
    }
    container
  } else {
    extension_container(entry)
  }
  let group = if remove {
    guard own_child(container, zeebe_uri, binding.group) is Some(group) else {
      return
    }
    group
  } else {
    extension_group(doc, container, binding.group)
  }
  if binding.tag == "" {
    if remove {
      group.unset(binding.attr)
    } else {
      group.set(binding.attr, binding.value)
    }
  } else {
    let matches = fn(e : @tree.Element) {
      e.uri == zeebe_uri &&
      e.name_part == binding.tag &&
      e.get(binding.key_attr) == Some(binding.key)
    }
    if remove {
      for child in group.children() {
        if matches(child) {
          child.unset(binding.attr)
          if child.content.is_empty() && child.attributes.length() == 1 {
            remove_children(group, fn(e) {
              physical_equal(e.content, child.content)
            })
          }
        }
      }
    } else {
      let child = match group.children().iter().find_first(matches) {
        Some(child) => child
        None => {
          let child = extension_node(doc, binding.tag)
          child.set(binding.key_attr, binding.key)
          group.append(child)
          child
        }
      }
      child.set(binding.attr, binding.value)
    }
  }
  if remove && group.attributes.is_empty() && group.content.is_empty() {
    remove_children(container, fn(e) {
      physical_equal(e.content, group.content)
    })
  }
}

///|
fn morph_element(
  doc : Document,
  entry : @model.Entry,
  target_type : String,
  allow_family~ : Bool = false,
) -> @model.Entry raise Failure {
  if target_type == "" || entry.kind == target_type {
    return entry
  }
  guard (
      allow_family ||
      (is_a(doc, entry, "Task") && doc.registry.is_a(target_type, "bpmn:Task"))
    ) &&
    doc.registry.type_by_name(target_type) is Some(schema) &&
    doc.parent(entry) is Some(parent) else {
    raise fail(
      "template-element-type",
      "Template type changes are supported between concrete task types",
      id=id(entry),
    )
  }
  let qualified = match entry.node.qualified.split_once(":") {
    Some((prefix, _)) => prefix.to_owned() + ":" + schema.tag
    None => schema.tag
  }
  for index, item in parent.node.content {
    if item is @tree.Child(child) &&
      physical_equal(child.content, entry.node.content) {
      parent.node.content[index] = @tree.Child({
        ..child,
        qualified,
        name_part: schema.tag,
      })
      doc.reindex()
      return required(doc, id(entry))
    }
  }
  raise fail(
    "template-element-type",
    "Cannot replace the selected task type",
    id=id(entry),
  )
}

///|
fn validate_replacement(
  doc : Document,
  entry : @model.Entry,
  target : String,
  task~ : Bool = true,
) -> Unit raise Failure {
  if target == "" || entry.kind == target {
    return
  }
  if entry.node.get("type", uri="http://www.w3.org/2001/XMLSchema-instance")
    is Some(_) {
    raise fail(
      if task {
        "incompatible-task-data"
      } else {
        "incompatible-element-data"
      },
      if task {
        "The task has an authored xsi:type override"
      } else {
        "The element has an authored xsi:type override"
      },
      id=id(entry),
    )
  }
  let current_fields = doc.registry.properties(entry.kind)
  let next_fields = doc.registry.properties(target)
  for property in current_fields {
    if next_fields.any(next => {
        next.uri == property.uri &&
        next.name == property.name &&
        next.kind == property.kind &&
        next.attribute == property.attribute &&
        next.reference == property.reference
      }) {
      continue
    }
    let retained = if property.attribute {
      entry.node.get(property.name, uri=doc.attribute_uri(entry, property))
      is Some(_)
    } else {
      doc
      .children(entry)
      .any(child => {
        child.property == property.name && child.node.uri == property.uri
      })
    }
    if retained {
      raise fail(
        if task {
          "incompatible-task-data"
        } else {
          "incompatible-element-data"
        },
        (if task {
          "The new task type cannot retain "
        } else {
          "The new element type cannot retain "
        }) +
        property.name,
        id=id(entry),
      )
    }
  }
}

///|
pub fn replace_task(
  doc : Document,
  entry : @model.Entry,
  type_name : String,
) -> Unit raise Failure {
  let target = "bpmn:" + type_name
  if !@model_ops.concrete_task(type_name) || !is_a(doc, entry, "Task") {
    raise fail(
      "unsupported-task-replacement",
      "Replace requires two compatible concrete task types",
      id=id(entry),
    )
  }
  if entry.kind == target {
    return
  }
  validate_replacement(doc, entry, target)
  ignore(morph_element(doc, entry, target))
}

///|
pub fn template_compatible(
  doc : Document,
  entry : @model.Entry,
  template : Json,
) -> Bool {
  let target = get_text(@schema.get(template, "elementType"), "value")
  @schema.array(@schema.get(template, "appliesTo")).any(t => {
    doc.is_a(entry, @schema.string(t))
  }) &&
  (
    target == "" ||
    target == entry.kind ||
    (is_a(doc, entry, "Task") && doc.registry.is_a(target, "bpmn:Task"))
  )
}

///|
pub fn apply_template(
  doc : Document,
  entry : @model.Entry,
  template : Json,
  previous : Json?,
) -> Unit raise Failure {
  apply_template_values(doc, entry, template, previous, [])
}

///|
pub fn apply_template_values(
  doc : Document,
  entry : @model.Entry,
  template : Json,
  previous : Json?,
  generated : Array[String],
) -> Unit raise Failure {
  let graph = checked_fields(template)
  if !template_compatible(doc, entry, template) {
    raise fail(
      "template-incompatible",
      "Template does not apply to the selected BPMN type",
      id=id(entry),
    )
  }
  let current = entry.node.get("modelerTemplate", uri=zeebe_uri)
  let same = template_matches(entry, template)
  if current is Some(_) && !same && previous is None {
    raise fail(
      "previous-template-required",
      "Provide the currently applied template to replace its owned properties",
      id=id(entry),
    )
  }
  if previous is Some(old) {
    ignore(checked_fields(old))
    require_template_match(entry, old)
  }
  let previous_fields = if same { Some(template) } else { previous }
  let owned = match previous_fields {
    Some(old) => committed_fields(doc, entry, checked_fields(old))
    None => []
  }
  let retained : Map[Int32, Json] = Map([])
  for i, next in graph.fields {
    let binding = parse_binding(next).unwrap()
    if owned
      .iter()
      .find_first(old => {
        binding_address(old.binding) == binding_address(binding)
      })
      is Some(old) &&
      (same || (is_generated(next) && is_generated(old.property))) &&
      !(old.value is Null) {
      retained[i] = old.value
    }
  }
  let target = get_text(@schema.get(template, "elementType"), "value")
  validate_replacement(doc, entry, target)
  let next = assigned_fields(graph, retained, generated)
  for field in owned {
    if !next.any(new => {
        binding_address(new.binding) == binding_address(field.binding)
      }) {
      edit_binding(doc, entry, field.binding, true)
    }
  }
  let entry = morph_element(doc, entry, target)
  for field in next {
    edit_binding(doc, entry, field.binding, false)
  }
  let version_text = template_version(template)
  let prefix = vendor_prefix(doc, "zeebe", zeebe_uri)
  entry.node.set(
    "modelerTemplate",
    template_id(template),
    uri=zeebe_uri,
    prefix~,
  )
  if version_text is Some(value) {
    entry.node.set("modelerTemplateVersion", value, uri=zeebe_uri, prefix~)
  } else {
    entry.node.unset("modelerTemplateVersion", uri=zeebe_uri)
  }
}

///|
/// Change the concrete tag while keeping the identity, extension tree and DI.
/// An incompatible authored field must be explicitly removed by the caller.
pub fn replace_element(
  doc : Document,
  entry : @model.Entry,
  type_name : String,
) -> Unit raise Failure {
  if is_a(doc, entry, "Task") {
    replace_task(doc, entry, type_name)
    return
  }
  let target = "bpmn:" + type_name
  let families = [
    [
      "ExclusiveGateway", "ParallelGateway", "InclusiveGateway", "ComplexGateway",
      "EventBasedGateway",
    ],
    ["SubProcess", "Transaction", "AdHocSubProcess"],
    ["Conversation", "SubConversation", "CallConversation"],
    ["StartEvent", "IntermediateCatchEvent"],
    ["EndEvent", "IntermediateThrowEvent"],
  ]
  guard families.any(types => {
    types.contains(type_name) && types.any(name => kind(entry, name))
  }) else {
    raise fail(
      "unsupported-element-replacement",
      "Expected compatible elements of the same family",
      id=id(entry),
    )
  }
  if entry.kind == target {
    return
  }
  validate_replacement(doc, entry, target, task=false)
  if is_a(doc, entry, "Event") {
    let needs_start = type_name == "StartEvent"
    let needs_end = type_name == "EndEvent"
    let forbidden_ref = if needs_start { "targetRef" } else { "sourceRef" }
    let illegal_flow = (needs_start || needs_end) &&
      doc.entries.any(e => {
        kind(e, "SequenceFlow") &&
        doc
        .resolve(e, e.node.get(forbidden_ref).unwrap_or(""))
        .map(t => t.index) ==
        Some(entry.index)
      })
    let incompatible_trigger = doc
      .children(entry)
      .any(e => {
        is_a(doc, e, "EventDefinition") &&
        (
          kind(e, "LinkEventDefinition") ||
          kind(e, "CancelEventDefinition") ||
          kind(e, "ErrorEventDefinition") ||
          kind(e, "TerminateEventDefinition")
        )
      })
    let subprocess = doc
      .parent(entry)
      .map(e => is_a(doc, e, "SubProcess"))
      .unwrap_or(false)
    if illegal_flow ||
      incompatible_trigger ||
      own_child(entry.node, @model.bpmn, "eventDefinitionRef") is Some(_) ||
      ((needs_start || kind(entry, "StartEvent")) && subprocess) {
      raise fail(
        "incompatible-element-data",
        "Event references or trigger require the original event type",
        id=id(entry),
      )
    }
  }
  if type_name == "ParallelGateway" || type_name == "EventBasedGateway" {
    for edge in doc.entries {
      if kind(edge, "SequenceFlow") &&
        doc
        .resolve(edge, edge.node.get("sourceRef").unwrap_or(""))
        .map(e => e.index) ==
        Some(entry.index) &&
        own_child(edge.node, @model.bpmn, "conditionExpression") is Some(_) {
        raise fail(
          "incompatible-element-data",
          "The target gateway does not permit conditional outgoing flows",
          id=id(entry),
        )
      }
    }
  }
  if kind(entry, "Transaction") &&
    doc.entries.any(e => {
      kind(e, "CancelEventDefinition") &&
      doc
      .parent(e)
      .map(event => {
        event.parent == Some(entry.index) ||
        doc
        .resolve(event, event.node.get("attachedToRef").unwrap_or(""))
        .map(host => host.index) ==
        Some(entry.index)
      })
      .unwrap_or(false)
    }) {
    raise fail(
      "incompatible-element-data",
      "A cancel event requires its transaction",
      id=id(entry),
    )
  }
  ignore(morph_element(doc, entry, target, allow_family=true))
}
