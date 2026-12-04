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
fn standard_boundary_schema_type(
  entry : Entry,
  value : String,
  name : String,
) -> Bool {
  let value = xml_reference_token(value)
  if value.split_once(":") is Some((prefix, _)) && !valid_id(prefix.to_owned()) {
    return false
  }
  resolve_name(value, entry.scope) == (bpmn, "t" + name)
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
    Some(value) => standard_boundary_schema_type(entry, value, name)
  }
}

///|
fn render_padded_subprocess_type(doc : Document, owner : Entry) -> Bool {
  // The index looks up the raw QName and falls back to the physical head.
  guard owner.kind == "bpmn:SubProcess" &&
    owner.node.uri == bpmn &&
    owner.node.name_part == "subProcess" &&
    owner.node.get("nil", uri=xsi) is None &&
    owner.node.get("type", uri=xsi) is Some(value) &&
    value != xml_reference_token(value) &&
    export_standard_declaration(doc, "SubProcess", "subProcess") else {
    return false
  }
  [("Transaction", "transaction"), ("AdHocSubProcess", "adHocSubProcess")].any(subtype => {
    let (name, tag) = subtype
    standard_boundary_schema_type(owner, value, name) &&
    export_standard_declaration(doc, name, tag) &&
    doc.registry.is_a("bpmn:" + name, owner.kind)
  })
}

///|
fn export_boundary_flow_scope(
  doc : Document,
  event : Entry,
  allow_padded_subprocess_type~ : Bool = false,
) -> Bool {
  // The index also visits opaque children. Require a chain of standard BPMN
  // flow containers all the way to definitions, including the property binding.
  for child = event {
    guard child.property == "flowElements" &&
      doc.parent(child) is Some(owner) &&
      doc.registry.is_a(child.kind, "bpmn:FlowElement") else {
      return false
    }
    if owner.parent == Some(0) {
      return owner.property == "rootElements" &&
        export_standard_element(doc, doc.entries[0], "Definitions") &&
        ["Process", "Choreography", "GlobalChoreographyTask"].any(name => {
          export_standard_element(doc, owner, name, heads=[
            ("RootElement", "rootElement"),
          ])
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
      (
        allow_padded_subprocess_type &&
        render_padded_subprocess_type(doc, owner)
      ) else {
      return false
    }
    continue owner
  }
}

///|
fn boundary_cancel_property(
  registry : @moddle.Registry,
  kind : String,
) -> @moddle.Property? {
  // Match the first unqualified property selected by Document::attribute.
  registry
  .properties(kind)
  .iter()
  .find_first(property => {
    property.name == "cancelActivity" && (property.attribute || property.body)
  })
}

///|
fn render_builtin_cancel_property(doc : Document, kind : String) -> Bool {
  // The live winner already passed the BPMN namespace and metadata checks.
  // Only an extension declaring the same property in that URI can mimic it.
  if !doc.extensions.any(descriptor => {
      @moddle.string(@moddle.get(descriptor, "uri")) == bpmn &&
      @moddle.array(@moddle.get(descriptor, "types")).any(entry => {
        @moddle.array(@moddle.get(entry, "properties")).any(property => {
          @moddle.name_part(@moddle.string(@moddle.get(property, "name"))) ==
          "cancelActivity"
        })
      })
    }) {
    return true
  }
  // The real winner has default=true. Probe the same collect order with only
  // the builtin default changed. If the winner follows it, it is the builtin
  // declaration. No property in the live registry or document is changed.
  let schema = descriptors().map(descriptor => {
    guard descriptor is Object(fields) &&
      fields.get("prefix") is Some(String("bpmn")) &&
      fields.get("types") is Some(Array(types)) else {
      return descriptor
    }
    let marked = fields.copy()
    marked["types"] = Json::array(
      types.map(entry => {
        guard entry is Object(fields) &&
          fields.get("name") is Some(String("BoundaryEvent")) &&
          fields.get("properties") is Some(Array(properties)) else {
          return entry
        }
        let marked = fields.copy()
        marked["properties"] = Json::array(
          properties.map(property => {
            guard property is Object(fields) &&
              fields.get("name") is Some(String("cancelActivity")) else {
              return property
            }
            let marked = fields.copy()
            marked["default"] = Json::boolean(false)
            Json::object(marked)
          }),
        )
        Json::object(marked)
      }),
    )
    Json::object(marked)
  })
  schema.append(doc.extensions)
  let probe = @moddle.Registry::new(schema)
  boundary_cancel_property(probe, kind) is Some(property) &&
  property.default_value is Some(False)
}

///|
/// Check whether the effective cancelActivity is the standard BPMN attribute.
pub fn has_standard_boundary_cancel_activity(
  doc : Document,
  event : Entry,
) -> Bool {
  guard boundary_cancel_property(doc.registry, event.kind) is Some(property) &&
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
  export_boundary_flow_scope(doc, event, allow_padded_subprocess_type=true) &&
  render_builtin_cancel_property(doc, event.kind)
}

///|
fn normalize_boundary_cancel_activity(copy : Document) -> Unit {
  for entry in copy.entries {
    guard export_standard_element(copy, entry, "BoundaryEvent", heads=[
        ("FlowElement", "flowElement"),
        ("Event", "event"),
      ]) &&
      export_boundary_flow_scope(copy, entry) &&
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
