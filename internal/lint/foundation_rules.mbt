///|
/// OMG BPMN 2.0.2 Tables 8.50 and 10.5–10.7. A deployment may provide
/// values for query parameters (§10.3.1), so an unbound required parameter
/// is a portability warning, not proof that the resource query will fail.
fn check_required_parameters(
  doc : Document,
  role : Entry,
  warn : Report,
) -> Unit {
  guard @graph.reference_child(doc, role, "resourceRef") is Some(link) &&
    @graph.resolve_child_ref(doc, link) is Some(resource) &&
    kind(resource, "Resource") else {
    return
  }
  let bound = Map([])
  for binding in children_of(doc, role, "ResourceParameterBinding") {
    if endpoint(doc, binding, "parameterRef") is Some(parameter) {
      bound[parameter.index] = true
    } else if attr(binding, "parameterRef") != "" {
      // An unresolved binding could be supplied by an imported model.
      return
    }
  }
  for parameter in children_of(doc, resource, "ResourceParameter") {
    if is_true(doc, parameter, "isRequired") && !bound.contains(parameter.index) {
      warn(
        "resource-required-parameter",
        role,
        "Required resource parameter " +
        parameter.id().unwrap_or(attr(parameter, "name")) +
        " needs a binding or a value supplied at deployment",
      )
    }
  }
}

///|
/// §10.4.1 Tables 10.53 and 10.56. A visual occurrence can omit its own
/// itemSubjectRef. Use the referenced data object's or store's declaration
/// when checking an untransformed copy.
fn association_item(doc : Document, item : Entry) -> Entry? {
  if item.node.get("itemSubjectRef") is Some(_) {
    return endpoint(doc, item, "itemSubjectRef")
  }
  let original = match item.kind {
    "bpmn:DataObjectReference" => endpoint(doc, item, "dataObjectRef")
    "bpmn:DataStoreReference" => endpoint(doc, item, "dataStoreRef")
    _ => None
  }
  original.bind(e => endpoint(doc, e, "itemSubjectRef"))
}

///|
/// §10.4.2, Execution Semantics for DataAssociation. A direct copy
/// needs one source. An assignment or transformation can compute a value
/// without a source port. Multiple sources are checked by check_data_association.
fn check_direct_copy(
  doc : Document,
  edge : Entry,
  report : Report,
  warn : Report,
) -> Unit {
  if has_child(edge, "transformation") || has_child(edge, "assignment") {
    return
  }
  let sources = @graph.reference_children(doc, edge, "sourceRef")
  if sources.is_empty() {
    report("data-source", edge, "A direct data copy needs one source")
    return
  }
  guard sources.length() == 1 &&
    @graph.resolve_child_ref(doc, sources[0]) is Some(source) &&
    @graph.reference_child(doc, edge, "targetRef") is Some(link) &&
    @graph.resolve_child_ref(doc, link) is Some(target) else {
    return
  }
  // The direct itemSubjectRef pair is checked by check_data_association.
  if source.node.get("itemSubjectRef") is Some(_) &&
    target.node.get("itemSubjectRef") is Some(_) {
    return
  }
  if association_item(doc, source) is Some(a) &&
    association_item(doc, target) is Some(b) &&
    kind(a, "ItemDefinition") &&
    kind(b, "ItemDefinition") &&
    a.index != b.index {
    warn(
      "data-transformation", edge, "The referenced data and port have different item definitions",
    )
  }
}

///|
/// §8.3.3 Table 8.7. XML preservation and a descriptor for a namespace
/// do not establish that an application implements an extension's semantics.
fn check_required_extension(e : Entry, report : Report, warn : Report) -> Unit {
  guard ["true", "1"].contains(attr(e, "mustUnderstand").trim().to_owned()) else {
    return
  }
  let name = attr(e, "definition").trim().to_owned()
  if name.is_empty() {
    report(
      "extension-definition", e, "A required extension must identify its definition",
    )
  } else {
    warn(
      "extension-understanding",
      e,
      "Confirm that the consuming application implements " + name,
    )
  }
}

///|
/// Tables 8.1 and 8.43 require language identifiers in URI form.
/// Check the scheme and lexical form only. No URI dereference is needed.
fn language_uri(value : String) -> Bool {
  guard value.trim().to_owned().split_once(":") is Some((scheme, suffix)) &&
    !scheme.is_empty() else {
    return false
  }
  for i, c in scheme.to_owned().to_array() {
    if (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') {
      continue
    }
    if i == 0 || !((c >= '0' && c <= '9') || ['+', '-', '.'].contains(c)) {
      return false
    }
  }
  let mut escaped = 0
  let mut fragment = false
  for c in suffix.to_owned() {
    if escaped > 0 {
      guard (c >= '0' && c <= '9') ||
        (c >= 'a' && c <= 'f') ||
        (c >= 'A' && c <= 'F') else {
        return false
      }
      escaped -= 1
    } else if c == '%' {
      escaped = 2
    } else if c == '#' {
      if fragment {
        return false
      }
      fragment = true
    } else if c.to_int() <= 32 ||
      c.to_int() >= 127 ||
      ['<', '>', '"', '{', '}', '|', '\\', '^', '`'].contains(c) {
      return false
    }
  }
  escaped == 0
}

///|
/// §8.4.10. Restrict structural conclusions to XML Schema 1.0 built-ins
/// whose variety is known without loading an external document. The
/// three list types are not atomic. Imported and custom types stay opaque.
fn xsd_atom(doc : Document, item : Entry) -> String? {
  let xsd = "http://www.w3.org/2001/XMLSchema"
  guard kind(item, "ItemDefinition") &&
    doc.tree.root.get("typeLanguage").unwrap_or(xsd).trim().to_owned() == xsd &&
    xml_token(attr(item, "structureRef")).split_once(":")
    is Some((prefix, name)) &&
    item.scope.get(prefix.to_owned()) == Some(xsd) else {
    return None
  }
  let value = name.to_owned()
  match value {
    "string"
    | "boolean"
    | "decimal"
    | "float"
    | "double"
    | "duration"
    | "dateTime"
    | "time"
    | "date"
    | "gYearMonth"
    | "gYear"
    | "gMonthDay"
    | "gDay"
    | "gMonth"
    | "hexBinary"
    | "base64Binary"
    | "anyURI"
    | "QName"
    | "NOTATION"
    | "normalizedString"
    | "token"
    | "language"
    | "Name"
    | "NCName"
    | "NMTOKEN"
    | "ID"
    | "IDREF"
    | "ENTITY"
    | "integer"
    | "nonPositiveInteger"
    | "negativeInteger"
    | "long"
    | "int"
    | "short"
    | "byte"
    | "nonNegativeInteger"
    | "unsignedLong"
    | "unsignedInt"
    | "unsignedShort"
    | "unsignedByte"
    | "positiveInteger" => Some(value)
    _ => None
  }
}

///|
/// Table 8.51 constrains the declared result and the executable-process
/// override. Never guess the result from a language-specific expression.
fn check_flow_contract(doc : Document, flow : Entry, report : Report) -> Unit {
  if xml_token(attr(flow, "isImmediate")) is ("false" | "0") &&
    in_executable_process(doc, flow) {
    report(
      "sequence-immediate", flow, "An executable process cannot permit unmodeled activities between sequence flow endpoints",
    )
  }
  for expression in doc.children(flow) {
    guard expression.node.uri == @model.bpmn &&
      expression.node.name_part == "conditionExpression" &&
      kind(expression, "FormalExpression") &&
      endpoint(doc, expression, "evaluatesToTypeRef") is Some(item) &&
      kind(item, "ItemDefinition") else {
      continue
    }
    if is_true(doc, item, "isCollection") ||
      xsd_atom(doc, item).map(t => t != "boolean").unwrap_or(false) {
      report(
        "sequence-condition-type", flow, "A sequence flow condition must have a scalar boolean result",
      )
    }
  }
}

///|
/// Tables 8.6, 8.20–8.24, 8.47–8.50 and §8.4.13. Work with resolved
/// references only: the offline linker may supply external declarations.
fn check_foundation_rules(
  doc : Document,
  active : Map[Int32, Bool],
  refs : Array[@model.Reference],
  graph : Connections,
  report : Report,
  warn : Report,
) -> Unit {
  for r in refs {
    guard r.target is Some(target) else { continue }
    if kind(r.owner, "Association") &&
      (r.property == "sourceRef" || r.property == "targetRef") {
      if !active.contains(target.index) || !is_a(doc, target, "BaseElement") {
        report(
          "association-endpoint",
          r.owner,
          "An association endpoint must be a BPMN base element",
        )
      }
    } else if r.property == "categoryValueRef" &&
      kind(target, "CategoryValue") &&
      (
        !active.contains(target.index) ||
        !doc.parent(target).map(p => kind(p, "Category")).unwrap_or(false)
      ) {
      report(
        "category-owner",
        r.owner,
        "The category value must belong to a model category",
      )
    } else if ["structureRef", "evaluatesToTypeRef", "type"].contains(
        r.property,
      ) &&
      r.descriptor.kind == "bpmn:ItemDefinition" &&
      (!active.contains(target.index) || !kind(target, "ItemDefinition")) {
      report(
        "item-definition-target",
        r.owner,
        r.property + " must identify an item definition",
      )
    }
  }
  for e in doc.entries {
    guard active.contains(e.index) else { continue }
    if kind(e, "Definitions") || kind(e, "FormalExpression") {
      let properties = if kind(e, "Definitions") {
        ["expressionLanguage", "typeLanguage"]
      } else {
        ["language"]
      }
      for name in properties {
        if e.node.get(name) is Some(value) && !language_uri(value) {
          report("language-uri", e, name + " requires a language URI")
        }
      }
    } else if kind(e, "Import") {
      // Table 8.2: importType is an absolute URI, unlike location.
      let uri = xml_token(attr(e, "importType"))
      if !language_uri(uri) || uri.contains("#") {
        report(
          "import-type-uri", e, "An import type must identify the document language by an absolute URI",
        )
      }
    } else if kind(e, "ItemDefinition") &&
      is_true(doc, e, "isCollection") &&
      xsd_atom(doc, e) is Some(_) {
      report(
        "item-collection-type", e, "An atomic XML Schema type cannot describe a collection",
      )
    } else if kind(e, "SequenceFlow") {
      check_flow_contract(doc, e, report)
    } else if kind(e, "Documentation") || kind(e, "TextAnnotation") {
      if e.node.get("textFormat") is Some(format) && !script_media_type(format) {
        report("text-format", e, "textFormat must be a MIME media type")
      }
    } else if kind(e, "Extension") {
      check_required_extension(e, report, warn)
    } else if is_a(doc, e, "Activity") {
      if graph.outgoing.get(e.index) is Some([edge]) &&
        has_condition(edge) &&
        endpoint(doc, e, "default").map(d => d.index) != Some(edge.index) {
        report(
          "conditional-activity-flow", edge, "An activity with a conditional sequence flow needs another outgoing flow",
        )
      }
    } else if is_a(doc, e, "ResourceRole") {
      check_required_parameters(doc, e, warn)
    } else if is_a(doc, e, "DataAssociation") {
      check_direct_copy(doc, e, report, warn)
    }
  }
}
