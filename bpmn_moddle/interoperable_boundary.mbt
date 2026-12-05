///|
fn export_standard_declaration(
  doc : Document,
  name : String,
  tag : String,
) -> Bool {
  let kind = "bpmn:" + name
  let schema_type = "t" + name
  // A replacement can reuse the builtin tag, xsi:type and property metadata.
  !doc.extensions.any(descriptor => {
    guard descriptor is Object(fields) &&
      fields.get("types") is Some(Array(types)) else {
      return false
    }
    let bpmn_prefix = fields.get("prefix") is Some(String("bpmn"))
    types.any(entry => {
      guard entry is Object(entry_fields) &&
        entry_fields.get("name") is Some(String(key)) else {
        return false
      }
      key == kind || (bpmn_prefix && key == name)
    })
  }) &&
  doc.registry.type_for(bpmn, tag) == kind &&
  doc.registry.xsi_type(bpmn, schema_type) == Some(kind) &&
  doc.registry.type_by_name(kind) is Some(declaration) &&
  declaration.uri == bpmn &&
  declaration.tag == tag &&
  declaration.xsi_name == schema_type
}

///|
fn standard_schema_type(entry : Entry, value : String, name : String) -> Bool {
  let value = xml_reference_token(value)
  if value.split_once(":") is Some((prefix, _)) && !valid_id(prefix.to_owned()) {
    return false
  }
  resolve_name(value, entry.scope) == (bpmn, "t" + name)
}

///|
pub fn Entry::accepts_bpmn_schema_type(self : Entry, name : String) -> Bool {
  self.node.get("nil", uri=xsi) is None &&
  self.node
  .get("type", uri=xsi)
  .map(value => standard_schema_type(self, value, name))
  .unwrap_or(true)
}

///|
fn export_standard_element(
  doc : Document,
  entry : Entry,
  name : String,
  heads~ : Array[(String, String)] = [],
) -> Bool {
  guard entry.node.uri == bpmn && entry.kind == "bpmn:" + name else {
    return false
  }
  let tag = name[:1].to_owned().to_lower() + name[1:].to_owned()
  guard entry.node.get("nil", uri=xsi) is None &&
    export_standard_declaration(doc, name, tag) else {
    return false
  }
  let physical = entry.node.name_part == tag
  guard physical ||
    heads.any(head => {
      let (head_type, head_tag) = head
      entry.node.name_part == head_tag &&
      export_standard_declaration(doc, head_type, head_tag) &&
      doc.registry.is_a(entry.kind, "bpmn:" + head_type)
    }) else {
    return false
  }
  match entry.node.get("type", uri=xsi) {
    None => physical
    Some(value) => standard_schema_type(entry, value, name)
  }
}

///|
fn padded_standard_subtype(
  doc : Document,
  entry : Entry,
  head : String,
  head_tag : String,
  types : Array[(String, String)],
) -> Bool {
  // The index looks up the raw QName and falls back to the physical head.
  guard entry.kind == "bpmn:" + head &&
    entry.node.uri == bpmn &&
    entry.node.name_part == head_tag &&
    entry.node.get("nil", uri=xsi) is None &&
    entry.node.get("type", uri=xsi) is Some(value) &&
    value != xml_reference_token(value) &&
    export_standard_declaration(doc, head, head_tag) else {
    return false
  }
  types.any(subtype => {
    let (name, tag) = subtype
    standard_schema_type(entry, value, name) &&
    export_standard_declaration(doc, name, tag) &&
    doc.registry.is_a("bpmn:" + name, entry.kind)
  })
}

///|
fn standard_flow_scope(
  doc : Document,
  entry : Entry,
  for_rendering~ : Bool = false,
  padded_subprocess_types~ : Array[(String, String)] = [],
) -> Bool {
  // The index also visits opaque children. Require a chain of standard BPMN
  // flow containers all the way to definitions, including the property binding.
  for child = entry {
    guard child.property == "flowElements" &&
      doc.parent(child) is Some(owner) &&
      doc.registry.is_a(child.kind, "bpmn:FlowElement") else {
      return false
    }
    if owner.parent == Some(0) {
      return owner.property == "rootElements" &&
        export_standard_element(doc, doc.entries[0], "Definitions") &&
        ["Process", "Choreography", "GlobalChoreographyTask"].any(name => {
          export_standard_element(
            doc,
            owner,
            name,
            heads=if for_rendering && name == "Choreography" {
              [
                ("RootElement", "rootElement"),
                ("Collaboration", "collaboration"),
              ]
            } else {
              [("RootElement", "rootElement")]
            },
          )
        })
    }
    guard ["SubProcess", "Transaction", "AdHocSubProcess", "SubChoreography"].any(name => {
          export_standard_element(
            doc,
            owner,
            name,
            heads=if name == "Transaction" || name == "AdHocSubProcess" {
              [("FlowElement", "flowElement"), ("SubProcess", "subProcess")]
            } else {
              [("FlowElement", "flowElement")]
            },
          )
        },
      ) ||
      padded_standard_subtype(
        doc, owner, "SubProcess", "subProcess", padded_subprocess_types,
      ) else {
      return false
    }
    continue owner
  }
}

///|
let standard_subprocess_types : Array[(String, String)] = [
  ("Transaction", "transaction"),
  ("AdHocSubProcess", "adHocSubProcess"),
]

///|
/// Check that a flow element is contained in the standard BPMN model.
pub fn has_standard_flow_scope(doc : Document, entry : Entry) -> Bool {
  standard_flow_scope(
    doc,
    entry,
    padded_subprocess_types=standard_subprocess_types,
  )
}

///|
pub fn has_standard_user_task_type(doc : Document, entry : Entry) -> Bool {
  export_standard_element(doc, entry, "UserTask", heads=[("Task", "task")]) ||
  padded_standard_subtype(doc, entry, "Task", "task", [("UserTask", "userTask")])
}

///|
fn render_boundary_cancel_activity_ambiguous(
  doc : Document,
  kind : String,
) -> Bool {
  let extensions = []
  for descriptor in doc.extensions {
    let prefix = @moddle.string(@moddle.get(descriptor, "prefix"))
    for entry in @moddle.array(@moddle.get(descriptor, "types")) {
      let name = @moddle.string(@moddle.get(entry, "name"))
      if name == "" {
        continue
      }
      // Use the same key as Registry::new and resolve the active declaration.
      let key = if name.contains(":") ||
        ["String", "Boolean", "Integer", "Real", "Element"].contains(name) {
        name
      } else {
        prefix + ":" + name
      }
      if doc.registry.type_by_name(key) is Some(active) {
        extensions.push(active)
      }
    }
  }
  extensions.any(declaration => {
    // Collection visits the boundary's own ancestry before applied traits.
    declaration.uri == bpmn &&
    declaration.properties.any(property => property.name == "cancelActivity") &&
    !doc.registry.is_a(kind, declaration.key) &&
    extensions.any(trait_entry => {
      trait_entry.traits.any(target => doc.registry.is_a(kind, target)) &&
      doc.registry.is_a(trait_entry.key, declaration.key)
    })
  })
}

///|
/// Check whether the effective cancelActivity is the standard BPMN attribute.
pub fn has_standard_boundary_cancel_activity(
  doc : Document,
  event : Entry,
) -> Bool {
  // Match the first unqualified property selected by Document::attribute.
  let selected = doc.registry
    .properties(event.kind)
    .iter()
    .find_first(property => {
      property.name == "cancelActivity" && (property.attribute || property.body)
    })
  guard selected is Some(property) &&
    property.uri == bpmn &&
    property.kind == "Boolean" &&
    property.attribute &&
    !property.reference &&
    !property.identifier &&
    !property.many &&
    !property.body &&
    property.override_name == "" &&
    property.override_type == "" &&
    property.default_value is Some(True) &&
    doc.attribute_uri(event, property) == "" else {
    return false
  }
  export_standard_element(doc, event, "BoundaryEvent", heads=[
    ("FlowElement", "flowElement"),
    ("Event", "event"),
  ]) &&
  !render_boundary_cancel_activity_ambiguous(doc, event.kind) &&
  standard_flow_scope(
    doc,
    event,
    for_rendering=true,
    padded_subprocess_types=standard_subprocess_types,
  )
}

///|
fn normalize_boundary_cancel_activity(copy : Document) -> Unit {
  for entry in copy.entries {
    guard export_standard_element(copy, entry, "BoundaryEvent", heads=[
        ("FlowElement", "flowElement"),
        ("Event", "event"),
      ]) &&
      standard_flow_scope(copy, entry) &&
      copy.registry
      .properties(entry.kind)
      .any(property => {
        property.uri == bpmn &&
        property.name == "cancelActivity" &&
        property.kind == "Boolean" &&
        property.attribute &&
        !property.reference &&
        !property.many
      }) else {
      continue
    }
    for attribute in entry.node.attributes {
      if attribute.qualified != "cancelActivity" || attribute.uri != "" {
        continue
      }
      let canonical = match xml_reference_token(attribute.value) {
        "true" | "1" => "true"
        "false" | "0" => "false"
        _ => continue
      }
      if attribute.value != canonical {
        attribute.value = canonical
      }
    }
  }
}
