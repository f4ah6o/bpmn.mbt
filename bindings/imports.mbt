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
/// Index public declarations only. Do not interpret schema contents as BPMN
/// or fetch any locations. Foreign schema validation is separate from linking.
fn external_snapshot(xml : String) -> Json raise @model.Failure {
  let root = (@tree.parse(xml) catch {
      _ => raise issue("invalid-xml", "Invalid imported XML")
    }).root
  let xsd = "http://www.w3.org/2001/XMLSchema"
  let wsdl = "http://www.w3.org/ns/wsdl"
  let wtype = "http://www.w3.org/TR/wsdl20/"
  guard (root.uri == xsd && root.name_part == "schema") ||
    (root.uri == wsdl && root.name_part == "description") else {
    raise issue(
      "invalid-root", "Expected an XML Schema or WSDL 2.0 description",
    )
  }
  let imports : Array[Json] = []
  let ids : Array[Json] = []
  let target_ns = root.get("targetNamespace").unwrap_or("")
  let add = fn(e : @tree.Element, kind : String) {
    if e.get("name") is Some(name) {
      ids.push(json([name, kind]))
    }
  }
  for child in root.children() {
    if child.uri != root.uri {
      continue
    }
    if child.name_part == "import" || child.name_part == "include" {
      let included = child.name_part == "include"
      let uri = if included {
        target_ns
      } else {
        child.get("namespace").unwrap_or("")
      }
      let attr = if root.uri == xsd { "schemaLocation" } else { "location" }
      imports.push(
        Json::object({
          "namespace": json(uri),
          "location": json(child.get(attr).unwrap_or("")),
          "type": json(if root.uri == xsd { xsd } else { wtype }),
        }),
      )
    } else if root.uri == xsd {
      if ["simpleType", "complexType", "element"].contains(child.name_part) {
        add(child, "xsd:structure")
      }
    } else if child.name_part == "interface" {
      add(child, "wsdl:interface")
      for op in child.children() {
        if op.uri == wsdl && op.name_part == "operation" {
          add(op, "wsdl:operation")
        }
      }
    } else if child.name_part == "service" {
      for endpoint in child.children() {
        if endpoint.uri == wsdl && endpoint.name_part == "endpoint" {
          add(endpoint, "wsdl:endpoint")
        }
      }
    }
  }
  Json::object({
    "namespace": json(target_ns),
    "type": json(if root.uri == xsd { xsd } else { wtype }),
    "imports": json(imports),
    "ids": json(ids),
    "types": Json::object({}),
    "references": Json::array([]),
  })
}
