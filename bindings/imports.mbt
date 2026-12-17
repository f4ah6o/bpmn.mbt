///|
/// Resolve the QName prefix at the exact element containing the value.
/// Export only information needed by the optional offline linker. The normal
/// parse snapshot does not grow when nobody requests import validation.
fn import_snapshot(doc : @bpmn.Document) -> Json {
  let target_ns = doc.tree.root.get("targetNamespace").unwrap_or("")
  let imports : Array[Json] = []
  let ids : Array[Json] = []
  let references : Array[Json] = []
  let active : Map[Int32, Bool] = Map([])
  let types : Map[String, Array[String]] = Map([])
  let add_ref = fn(
    owner : @model.Entry,
    location : @model.Entry,
    property : String,
    value : String,
    expected : String,
  ) {
    let (uri, name) = match value.split_once(":") {
      Some((p, n)) => (location.scope.get(p.to_owned()), n.to_owned())
      None => (Some(target_ns), value)
    }
    references.push(
      Json::object({
        "owner": json(owner.id().unwrap_or("")),
        "ownerIndex": json(owner.index),
        "locationIndex": json(location.index),
        "parentIndex": json(owner.parent.unwrap_or(-1)),
        "property": json(property),
        "value": json(value),
        "uri": json(uri.unwrap_or("")),
        "name": json(name),
        "expected": json(expected),
      }),
    )
  }
  for e in doc.entries {
    if e.node.uri != @model.bpmn ||
      (e.parent is Some(p) && !active.contains(p)) ||
      ["extensionElements", "documentation"].contains(e.node.name_part) {
      continue
    }
    active[e.index] = true
    if e.kind == "bpmn:Import" && e.parent == Some(0) {
      imports.push(
        Json::object({
          "namespace": json(e.node.get("namespace").unwrap_or("")),
          "location": json(e.node.get("location").unwrap_or("")),
          "type": json(e.node.get("importType").unwrap_or("")),
        }),
      )
    }
    if e.id() is Some(id) {
      ids.push(json([id, e.kind]))
      if !types.contains(e.kind) {
        let parents = [e.kind]
        for i = 0; i < parents.length(); i = i + 1 {
          if doc.registry.type_by_name(parents[i]) is Some(t) {
            for parent in t.parents {
              if !parents.contains(parent) {
                parents.push(parent)
              }
            }
          }
        }
        types[e.kind] = parents
      }
    }
    // Structure and implementation QNames can name declarations from a
    // non-BPMN document. Unqualified vendor type strings are left alone.
    let (key, expected) = match e.kind {
      "bpmn:ItemDefinition" => ("structureRef", "xsd:structure")
      "bpmn:Interface" => ("implementationRef", "wsdl:interface")
      "bpmn:Operation" => ("implementationRef", "wsdl:operation")
      "bpmn:EndPoint" => ("implementationRef", "wsdl:endpoint")
      _ => ("", "")
    }
    if key != "" && e.node.get(key) is Some(value) && value.contains(":") {
      add_ref(e, e, key, value.trim().to_owned(), expected)
    }
    // BPMN-moddle declares calledElement as a string, not a reference.
    if e.kind == "bpmn:CallActivity" &&
      e.node.get("calledElement") is Some(value) {
      add_ref(
        e,
        e,
        "calledElement",
        value.trim().to_owned(),
        "bpmn:CallableElement",
      )
    }
  }
  for r in doc.references() {
    if active.contains(r.owner.index) && r.descriptor.uri == @model.bpmn {
      add_ref(r.owner, r.location, r.property, r.text, r.descriptor.kind)
    }
  }
  Json::object({
    "namespace": json(target_ns),
    "imports": json(imports),
    "ids": json(ids),
    "types": json(types),
    "references": json(references),
  })
}

///|
/// Preserve scoped namespace declarations, including rebindings on QName
/// attributes below a WSDL types element. The caller resolves include/import
/// locations solely against its explicit catalog.
fn external_node(node : @tree.Element) -> Json {
  let attributes : Map[String, String] = Map([])
  for attr in node.attributes {
    if attr.uri == "" {
      attributes[attr.name_part] = attr.value
    }
  }
  Json::object({
    "tag": json(node.name_part),
    "qualified": json(node.qualified),
    "line": json(node.line),
    "text": json(node.text()),
    "allAttrs": json(node.attributes.map(a => [a.qualified, a.value])),
    "namespaced": json(
      node.attributes
      .filter(a => a.uri != "")
      .map(a => [a.uri, a.name_part, a.value]),
    ),
    "uri": json(node.uri),
    "attrs": json(attributes),
    "xmlns": json(node.declarations),
    "children": json(node.children().map(external_node)),
  })
}

///|
fn external_snapshot(xml : String) -> Json raise @model.Failure {
  let root = (@tree.parse(xml) catch {
      _ => raise issue("invalid-xml", "Invalid imported XML")
    }).root
  let language = match (root.uri, root.name_part) {
    ("http://www.w3.org/2001/XMLSchema", "schema") => root.uri
    ("http://www.w3.org/ns/ws-policy", "Policy" | "PolicyAttachment")
    | (
      "http://schemas.xmlsoap.org/ws/2004/09/policy",
      "Policy"
      | "PolicyAttachment",
    ) => root.uri
    ("http://schemas.xmlsoap.org/wsdl/", "definitions") => root.uri
    ("http://www.w3.org/ns/wsdl", "description") =>
      "http://www.w3.org/TR/wsdl20/"
    _ =>
      raise issue(
        "invalid-root", "Expected an XML Schema, WSDL description or WS-Policy expression",
      )
  }
  Json::object({ "type": json(language), "tree": external_node(root) })
}
