///|
let xor_flow_order_rule = "xor-unconditional-flow-order"

///|
let xsi_uri = "http://www.w3.org/2001/XMLSchema-instance"

///|
fn xml_token(value : String) -> String {
  value.trim(chars=" \t\r\n").to_owned()
}

///|
fn standard_tag(entry : @model.Entry, type_name : String, tag : String) -> Bool {
  kind(entry, type_name) &&
  entry.node.uri == @model.bpmn &&
  entry.node.name_part == tag &&
  entry.node.get("type", uri=xsi_uri) is None
}

///|
fn unique_id(entry : @model.Entry, duplicates : Set[String]) -> Bool {
  @model.valid_id(id(entry)) && !duplicates.contains(id(entry))
}

///|
fn executable_flow_scope(
  doc : Document,
  scope : @model.Entry,
  duplicates : Set[String],
) -> Bool {
  let mut cursor = scope
  while unique_id(cursor, duplicates) {
    guard doc.parent(cursor) is Some(parent) else { return false }
    if standard_tag(cursor, "Process", "process") {
      return parent.index == 0 &&
        standard_tag(parent, "Definitions", "definitions") &&
        cursor.node.attributes
        .filter(a => a.name_part == "isExecutable")
        .length() ==
        1 &&
        xml_token(attr(cursor, "isExecutable")) is ("true" | "1")
    }
    guard standard_tag(cursor, "SubProcess", "subProcess") ||
      standard_tag(cursor, "Transaction", "transaction") else {
      return false
    }
    cursor = parent
  }
  false
}

///|
fn resolve_xor_reference(
  doc : Document,
  owner : @model.Entry,
  value : String,
) -> @model.Entry? {
  let token = xml_token(value)
  let valid = match token.split_once(":") {
    Some((prefix, name_part)) =>
      @model.valid_id(prefix.to_owned()) &&
      @model.valid_id(name_part.to_owned())
    None => @model.valid_id(token)
  }
  guard valid else { return None }
  doc.resolve(owner, token)
}

///|
fn xor_outgoing_index(
  doc : Document,
) -> (Map[String, Array[@model.Entry]], Set[Int32]) {
  let outgoing : Map[String, Array[@model.Entry]] = Map([])
  let unknown_sources = Set([])
  // The document index visits siblings in the order of their XML elements.
  for edge in doc.entries {
    guard edge.node.name_part == "sequenceFlow" ||
      is_a(doc, edge, "SequenceFlow") else {
      continue
    }
    // An unresolved or foreign-qualified source can still make the order
    // uncertain for a gateway with that local ID.
    let source_ids = Set([])
    for attribute in edge.node.attributes {
      if attribute.name_part == "sourceRef" {
        let token = xml_token(attribute.value)
        let name_part = match token.split_once(":") {
          Some((_, name_part)) => name_part.to_owned()
          None => token
        }
        if @model.valid_id(name_part) {
          source_ids.insert(name_part)
        }
      }
    }
    if source_ids.is_empty() && edge.parent is Some(scope) {
      unknown_sources.insert(scope)
    }
    for source in source_ids {
      let edges = outgoing.get(source).unwrap_or([])
      edges.push(edge)
      outgoing[source] = edges
    }
  }
  (outgoing, unknown_sources)
}

///|
fn regular_xor_flow(
  doc : Document,
  gateway : @model.Entry,
  edge : @model.Entry,
  duplicates : Set[String],
) -> Bool {
  guard standard_tag(edge, "SequenceFlow", "sequenceFlow") &&
    edge.parent == gateway.parent &&
    unique_id(edge, duplicates) &&
    edge.node.attributes.filter(a => a.name_part == "sourceRef").length() == 1 &&
    edge.node.attributes.filter(a => a.name_part == "targetRef").length() == 1 &&
    resolve_xor_reference(doc, edge, attr(edge, "sourceRef")) is Some(source) &&
    source.index == gateway.index &&
    resolve_xor_reference(doc, edge, attr(edge, "targetRef")) is Some(target) else {
    return false
  }
  target.parent == gateway.parent &&
  unique_id(target, duplicates) &&
  target.node.uri == @model.bpmn &&
  target.node.get("type", uri=xsi_uri) is None &&
  is_a(doc, target, "FlowNode") &&
  !kind(target, "StartEvent") &&
  !kind(target, "BoundaryEvent") &&
  target.node.get("triggeredByEvent").map(xml_token)
  is (None | Some("false" | "0"))
}

///|
fn text_content(entry : @model.Entry) -> Bool {
  entry.node.content.all(item => {
    item is (@tree.Text(_) | @tree.CData(_) | @tree.Comment(_) | @tree.PI(_, _))
  })
}

///|
/// None means a condition or extension whose routing semantics are uncertain.
fn xor_flow_condition(doc : Document, edge : @model.Entry) -> Bool? {
  guard xml_token(edge.node.text()) == "" &&
    edge.node.attributes.all(a => {
      a.uri == "" &&
      a.name_part is ("id" | "name" | "sourceRef" | "targetRef" | "isImmediate")
    }) &&
    edge.node.get("isImmediate").map(xml_token)
    is (None | Some("true" | "false" | "0" | "1")) else {
    return None
  }
  let mut conditioned = false
  for child in doc.children(edge) {
    guard child.node.uri == @model.bpmn else { return None }
    match child.node.name_part {
      "documentation" => ()
      "conditionExpression" => {
        guard !conditioned &&
          text_content(child) &&
          xml_token(child.node.text()) != "" &&
          child.node.attributes.length() <= 1 &&
          child.node.attributes.all(a => {
            a.uri == xsi_uri && a.name_part == "type"
          }) else {
          return None
        }
        if child.node.get("type", uri=xsi_uri) is Some(raw_type) {
          let (uri, name) = match xml_token(raw_type).split_once(":") {
            Some((prefix, name_part)) if @model.valid_id(prefix.to_owned()) =>
              (child.scope.get(prefix.to_owned()), name_part.to_owned())
            Some(_) => (None, "")
            None => (child.scope.get(""), xml_token(raw_type))
          }
          guard uri == Some(@model.bpmn) && name == "tFormalExpression" else {
            return None
          }
        }
        conditioned = true
      }
      _ => return None
    }
  }
  Some(conditioned)
}

///|
fn xor_outgoing_agrees(
  doc : Document,
  gateway : @model.Entry,
  edges : Array[@model.Entry],
) -> Bool {
  guard !gateway.node.attributes.any(a => a.name_part == "outgoing") else {
    return false
  }
  let explicit = doc
    .children(gateway)
    .filter(child => child.node.name_part == "outgoing")
  if explicit.is_empty() {
    return true
  }
  guard explicit.length() == edges.length() else { return false }
  for index, child in explicit {
    guard child.node.uri == @model.bpmn &&
      child.node.attributes.is_empty() &&
      text_content(child) &&
      resolve_xor_reference(doc, child, child.node.text()) is Some(edge) &&
      edge.index == edges[index].index else {
      return false
    }
  }
  true
}

///|
fn xor_shadowing_flow(
  doc : Document,
  gateway : @model.Entry,
  edges : Array[@model.Entry],
) -> @model.Entry? {
  guard !doc.children(gateway).any(child => child.node.name_part == "default") else {
    return None
  }
  let defaults = gateway.node.attributes.filter(a => a.name_part == "default")
  let default = match defaults {
    [] => None
    [a] if a.uri == "" => {
      guard resolve_xor_reference(doc, gateway, a.value) is Some(flow) &&
        edges.any(edge => edge.index == flow.index) else {
        return None
      }
      Some(flow.index)
    }
    _ => return None
  }
  let mut first_unconditional = None
  let mut shadowing = None
  for edge in edges {
    guard xor_flow_condition(doc, edge) is Some(conditioned) else {
      return None
    }
    if default == Some(edge.index) {
      guard !conditioned else { return None }
    } else if conditioned {
      if shadowing is None {
        shadowing = first_unconditional
      }
    } else if first_unconditional is None {
      first_unconditional = Some(edge)
    }
  }
  shadowing
}

///|
fn check_xor_flow_order(doc : Document, report : Report) -> Unit {
  let duplicates = Set([])
  for issue in doc.diagnostics {
    if issue.code == "duplicate-id" && issue.element_id is Some(id) {
      duplicates.insert(id)
    }
  }
  let (outgoing, unknown_sources) = xor_outgoing_index(doc)
  for gateway in doc.entries {
    guard standard_tag(gateway, "ExclusiveGateway", "exclusiveGateway") &&
      unique_id(gateway, duplicates) &&
      doc.parent(gateway) is Some(scope) &&
      !unknown_sources.contains(scope.index) &&
      outgoing.get(id(gateway)) is Some(edges) &&
      edges.length() >= 2 &&
      executable_flow_scope(doc, scope, duplicates) &&
      edges.all(edge => regular_xor_flow(doc, gateway, edge, duplicates)) &&
      xor_outgoing_agrees(doc, gateway, edges) &&
      xor_shadowing_flow(doc, gateway, edges) is Some(edge) else {
      continue
    }
    report(
      xor_flow_order_rule, edge, "This unconditional flow can run before a later conditional flow. Add a condition or set this flow as the default.",
    )
  }
}
