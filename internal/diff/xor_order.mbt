///|
using @model_ops {is_a, kind}

///|
let xor_order_property = "$conditionalBranchOrder"

///|
let xor_mixed_order_property = "$branchSelectionOrder"

///|
let xsi_uri = "http://www.w3.org/2001/XMLSchema-instance"

///|
fn xml_token(value : String) -> String {
  value.trim(chars=" \t\r\n").to_owned()
}

///|
fn has_no_xsi_nil(entry : @model.Entry) -> Bool {
  // These standard BPMN elements are non-nillable, even for xsi:nil="false".
  entry.node.get("nil", uri=xsi_uri) is None
}

///|
fn standard_tag(entry : @model.Entry, type_name : String, tag : String) -> Bool {
  entry.node.uri == @model.bpmn &&
  entry.node.name_part == tag &&
  kind(entry, type_name) &&
  entry.node.get("type", uri=xsi_uri) is None
}

///|
fn nested_flow_scope(entry : @model.Entry) -> Bool {
  standard_tag(entry, "SubProcess", "subProcess") ||
  standard_tag(entry, "Transaction", "transaction") ||
  standard_tag(entry, "AdHocSubProcess", "adHocSubProcess")
}

///|
priv struct XorIndex {
  ids : Map[String, Int32]
  flows : Map[String, Array[@model.Entry]]
  unknown_sources : Set[Int32]
}

///|
fn xor_index(doc : Document) -> XorIndex {
  let ids = Map([])
  let flows : Map[String, Array[@model.Entry]] = Map([])
  let unknown_sources = Set([])
  for entry in doc.entries {
    // Even an opaque element carrying an authored ID can make identity ambiguous.
    for a in entry.node.attributes {
      if a.name_part == "id" &&
        (a.uri == "" || a.uri == "http://www.w3.org/XML/1998/namespace") {
        let key = xml_token(a.value)
        ids[key] = ids.get(key).unwrap_or(0) + 1
      }
    }
    guard (
        entry.node.name_part == "sequenceFlow" ||
        is_a(doc, entry, "SequenceFlow")
      ) &&
      doc.parent(entry) is Some(scope) &&
      (standard_tag(scope, "Process", "process") || nested_flow_scope(scope)) else {
      continue
    }
    // This is a candidate index only. Retain suspect spellings and validate
    // their namespace, XML name syntax, and owner below before using the order.
    let sources = Set([])
    for a in entry.node.attributes {
      if a.name_part == "sourceRef" {
        let name_part = xml_token(a.value)
          .split(":")
          .last()
          .map(name => xml_token(name.to_owned()))
          .unwrap_or("")
        if @model.valid_id(name_part) {
          sources.insert(name_part)
        }
      }
    }
    if sources.is_empty() {
      unknown_sources.insert(scope.index)
    }
    for source in sources {
      let edges = flows.get(source).unwrap_or([])
      edges.push(entry)
      flows[source] = edges
    }
  }
  for issue in doc.diagnostics {
    if issue.code == "duplicate-id" && issue.element_id is Some(key) {
      ids[key] = 2
    }
  }
  { ids, flows, unknown_sources, }
}

///|
fn XorIndex::unique(self : XorIndex, entry : @model.Entry) -> Bool {
  let key = id(entry)
  @model.valid_id(key) && self.ids.get(key) == Some(1)
}

///|
fn flow_scope(
  doc : Document,
  index : XorIndex,
  scope : @model.Entry,
) -> Array[(String, String)]? {
  let path = []
  for cursor = scope {
    guard has_no_xsi_nil(cursor) &&
      index.unique(cursor) &&
      doc.parent(cursor) is Some(parent) else {
      return None
    }
    path.push((cursor.kind, id(cursor)))
    if standard_tag(cursor, "Process", "process") {
      guard parent.index == 0 &&
        standard_tag(parent, "Definitions", "definitions") &&
        has_no_xsi_nil(parent) else {
        return None
      }
      return Some(path)
    }
    guard nested_flow_scope(cursor) else { return None }
    continue parent
  }
}

///|
fn split_qname(raw : String) -> (String, String)? {
  let token = xml_token(raw)
  match token.split_once(":") {
    Some((prefix, name_part)) if @model.valid_id(prefix.to_owned()) &&
      @model.valid_id(name_part.to_owned()) =>
      Some((prefix.to_owned(), name_part.to_owned()))
    None if @model.valid_id(token) => Some(("", token))
    _ => None
  }
}

///|
fn expanded_qname(entry : @model.Entry, raw : String) -> (String, String)? {
  guard split_qname(raw) is Some((prefix, name_part)) else { return None }
  let uri = if prefix == "xml" {
    "http://www.w3.org/XML/1998/namespace"
  } else {
    entry.scope.get(prefix).unwrap_or("")
  }
  guard prefix == "" || uri != "" else { return None }
  Some((uri, name_part))
}

///|
fn resolve_local(
  doc : Document,
  index : XorIndex,
  owner : @model.Entry,
  raw : String,
  qname~ : Bool = false,
) -> @model.Entry? {
  guard split_qname(raw) is Some((prefix, name_part)) else { return None }
  // BPMN local IDREFs are bare IDs. Also accept the Workbench's qualified
  // local references when the prefix in this scope names the definitions.
  if prefix != "" {
    guard owner.scope.get(prefix) is Some(uri) &&
      uri != "" &&
      doc.tree.root.get("targetNamespace").map(xml_token) == Some(uri) else {
      return None
    }
  } else if qname {
    let uri = owner.scope.get("").unwrap_or("")
    // Outgoing elements can use a default namespace. Preserve bare IDs in
    // the usual BPMN default namespace and reject foreign default bindings.
    guard uri == "" ||
      uri == @model.bpmn ||
      doc.tree.root.get("targetNamespace").map(xml_token) == Some(uri) else {
      return None
    }
  }
  doc.lookup(name_part).filter(entry => index.unique(entry))
}

///|
fn text_only(entry : @model.Entry) -> Bool {
  entry.node.content.all(item => {
    item is (@tree.Text(_) | @tree.CData(_) | @tree.Comment(_) | @tree.PI(_, _))
  })
}

///|
fn condition_signature(doc : Document, entry : @model.Entry) -> Json? {
  guard entry.node.uri == @model.bpmn &&
    has_no_xsi_nil(entry) &&
    text_only(entry) &&
    xml_token(entry.node.text()) != "" else {
    return None
  }
  let type_name = match entry.node.get("type", uri=xsi_uri) {
    None => "tExpression"
    Some(raw) => {
      guard expanded_qname(entry, raw) is Some((uri, name)) &&
        uri == @model.bpmn &&
        name is ("tExpression" | "tFormalExpression") else {
        return None
      }
      name
    }
  }
  guard entry.node.attributes.all(a => {
    (a.uri == xsi_uri && a.name_part == "type") ||
    (
      a.uri == "" &&
      (
        a.name_part == "id" ||
        (
          type_name == "tFormalExpression" &&
          a.name_part is ("language" | "evaluatesToTypeRef")
        )
      )
    )
  }) else {
    return None
  }
  let language = match entry.node.get("language") {
    None => doc.tree.root.get("expressionLanguage")
    explicit => explicit
  }
  // The full in-scope map can affect expression meaning. A changed unused
  // binding can also suppress the order row.
  let prefixes = entry.scope.keys().to_array()
  prefixes.sort()
  let bindings = prefixes.map(prefix => (prefix, entry.scope[prefix]))
  let result = [
    Json::string(type_name),
    Json::string(entry.node.text()),
    to_json(language),
    to_json(bindings),
  ]
  if entry.node.get("evaluatesToTypeRef") is Some(raw) {
    guard expanded_qname(entry, raw) is Some((uri, name_part)) else {
      return None
    }
    result.push(Json::string(uri))
    result.push(Json::string(name_part))
  }
  Some(Json::array(result))
}

///|
fn outgoing_agrees(
  doc : Document,
  index : XorIndex,
  explicit : Array[@model.Entry],
  flows : Array[@model.Entry],
) -> Bool {
  if explicit.is_empty() {
    return true
  }
  guard explicit.length() == flows.length() else { return false }
  for position, child in explicit {
    guard child.node.uri == @model.bpmn &&
      child.node.attributes.is_empty() &&
      text_only(child) &&
      resolve_local(doc, index, child, child.node.text(), qname=true)
      is Some(flow) &&
      flow.index == flows[position].index else {
      return false
    }
  }
  true
}

///|
fn standard_target(doc : Document, target : @model.Entry) -> Bool {
  target.node.uri == @model.bpmn &&
  has_no_xsi_nil(target) &&
  target.node.get("type", uri=xsi_uri) is None &&
  is_a(doc, target, "FlowNode") &&
  target.kind == doc.registry.type_for(@model.bpmn, target.node.name_part) &&
  !(target.node.name_part
  is ("flowNode"
  | "activity"
  | "gateway"
  | "event"
  | "catchEvent"
  | "throwEvent"
  | "startEvent"
  | "boundaryEvent")) &&
  !is_a(doc, target, "ChoreographyActivity") &&
  target.node.get("triggeredByEvent").map(xml_token)
  is (None | Some("0" | "false"))
}

///|
priv struct XorOrder {
  scope : Array[(String, String)]
  default_id : String?
  branches : Map[String, Json]
  order : Array[String]
  property : String
  explicit_order_mask : Array[String?]?
}

///|
fn xor_order(
  doc : Document,
  index : XorIndex,
  gateway : @model.Entry,
) -> XorOrder? {
  guard standard_tag(gateway, "ExclusiveGateway", "exclusiveGateway") &&
    has_no_xsi_nil(gateway) &&
    index.unique(gateway) &&
    doc.parent(gateway) is Some(parent) &&
    !index.unknown_sources.contains(parent.index) &&
    index.flows.get(id(gateway)) is Some(flows) &&
    flows.length() >= 2 &&
    flow_scope(doc, index, parent) is Some(scope) &&
    !gateway.node.attributes.any(a => a.name_part == "outgoing") else {
    return None
  }
  let children = doc.children(gateway)
  guard !children.any(child => child.node.name_part == "default") else {
    return None
  }
  let default_id = match
    gateway.node.attributes.filter(a => a.name_part == "default") {
    [] => None
    [a] if a.uri == "" => {
      guard resolve_local(doc, index, gateway, a.value) is Some(flow) &&
        flows.any(candidate => candidate.index == flow.index) else {
        return None
      }
      Some(id(flow))
    }
    _ => return None
  }
  let explicit = children.filter(child => child.node.name_part == "outgoing")
  guard outgoing_agrees(doc, index, explicit, flows) else { return None }

  let branches = Map([])
  let order = []
  let explicit_order_mask = if explicit.is_empty() { None } else { Some([]) }
  // The index visits siblings in physical XML order.
  for flow in flows {
    guard standard_tag(flow, "SequenceFlow", "sequenceFlow") &&
      has_no_xsi_nil(flow) &&
      flow.parent == gateway.parent &&
      index.unique(flow) &&
      flow.node.attributes.all(a => {
        a.uri == "" &&
        a.name_part
        is ("id" | "name" | "sourceRef" | "targetRef" | "isImmediate")
      }) &&
      resolve_local(doc, index, flow, flow.node.get("sourceRef").unwrap_or(""))
      is Some(source) &&
      source.index == gateway.index &&
      resolve_local(doc, index, flow, flow.node.get("targetRef").unwrap_or(""))
      is Some(target) &&
      target.parent == gateway.parent &&
      standard_target(doc, target) &&
      xml_token(flow.node.text()) == "" else {
      return None
    }
    let immediate = match flow.node.get("isImmediate").map(xml_token) {
      None => Json::null()
      Some("true" | "1") => Json::boolean(true)
      Some("false" | "0") => Json::boolean(false)
      _ => return None
    }
    let routing = doc
      .children(flow)
      .filter(child => {
        !(child.node.uri == @model.bpmn &&
        child.node.name_part
        is ("documentation" | "auditing" | "monitoring" | "categoryValueRef"))
      })
    let key = id(flow)
    let condition = match routing {
      [] => Json::null()
      [child] if default_id != Some(key) &&
        child.node.name_part == "conditionExpression" => {
        guard condition_signature(doc, child) is Some(signature) else {
          return None
        }
        signature
      }
      _ => return None
    }
    branches[key] = Json::array([
      Json::string(id(target)),
      Json::string(target.kind),
      immediate,
      condition,
    ])
    let prioritized = default_id != Some(key) && condition != Json::null()
    if prioritized {
      order.push(key)
    }
    if explicit_order_mask is Some(mask) {
      mask.push(if prioritized { None } else { Some(key) })
    }
  }
  if order.length() >= 2 {
    return Some({
      scope,
      default_id,
      branches,
      order,
      property: xor_order_property,
      explicit_order_mask,
    })
  }
  // Camunda and Flowable also choose the first matching flow when the
  // only other candidate is unconditional. Restrict this separate row to
  // a plain gateway in an explicitly executable top-level process.
  guard order.length() == 1 &&
    flows.length() == 2 &&
    default_id is None &&
    explicit.is_empty() &&
    standard_tag(parent, "Process", "process") &&
    parent.node.attributes.filter(a => a.name_part == "isExecutable").length() ==
    1 &&
    parent.node.get("isExecutable").map(xml_token) is Some("true" | "1") &&
    gateway.node.attributes.all(a => {
      a.uri == "" && a.name_part is ("id" | "name" | "gatewayDirection")
    }) &&
    gateway.node.get("gatewayDirection").map(xml_token)
    is (None | Some("Unspecified" | "Diverging" | "Mixed")) &&
    xml_token(gateway.node.text()) == "" &&
    children.all(child => {
      guard child.node.uri == @model.bpmn else { return false }
      if child.node.name_part == "documentation" {
        return true
      }
      child.node.name_part == "incoming" &&
      child.node.attributes.is_empty() &&
      text_only(child) &&
      resolve_local(doc, index, child, child.node.text(), qname=true)
      is Some(incoming) &&
      standard_tag(incoming, "SequenceFlow", "sequenceFlow") &&
      has_no_xsi_nil(incoming) &&
      incoming.parent == gateway.parent &&
      incoming.node.attributes.filter(a => a.name_part == "targetRef").length() ==
      1 &&
      resolve_local(
        doc,
        index,
        incoming,
        incoming.node.get("targetRef").unwrap_or(""),
      )
      is Some(target) &&
      target.index == gateway.index
    }) else {
    return None
  }
  Some({
    scope,
    default_id,
    branches,
    order: flows.map(flow => id(flow)),
    property: xor_mixed_order_property,
    explicit_order_mask: None,
  })
}
