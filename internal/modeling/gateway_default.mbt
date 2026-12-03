///|
#derive(ToJson)
pub struct DefaultFlowChoice {
  id : String
  name : String
}

///|
#derive(ToJson)
pub struct GatewayDefaultOptions {
  reference : String?
  current : DefaultFlowChoice?
  alternatives : Array[DefaultFlowChoice]
}

///|
fn identified_entry(entry : @model.Entry, duplicates : Set[String]) -> Bool {
  @model.valid_id(id(entry)) && !duplicates.contains(id(entry))
}

///|
fn exclusive_gateway_scope(
  doc : Document,
  gateway : @model.Entry,
) -> @model.Entry? {
  guard kind(gateway, "ExclusiveGateway") &&
    gateway.node.uri == @model.bpmn &&
    gateway.node.name_part == "exclusiveGateway" &&
    @model.valid_id(id(gateway)) &&
    doc.parent(gateway) is Some(scope) &&
    scope.node.uri == @model.bpmn &&
    is_a(doc, scope, "FlowElementsContainer") else {
    return None
  }
  Some(scope)
}

///|
fn outgoing_default_flow(
  doc : Document,
  gateway : @model.Entry,
  flow : @model.Entry,
  duplicates : Set[String],
) -> Bool {
  kind(flow, "SequenceFlow") &&
  flow.node.uri == @model.bpmn &&
  flow.node.name_part == "sequenceFlow" &&
  identified_entry(flow, duplicates) &&
  flow.parent == gateway.parent &&
  doc.resolve(flow, attr(flow, "sourceRef").trim().to_owned()) is Some(source) &&
  source.index == gateway.index &&
  doc.resolve(flow, attr(flow, "targetRef").trim().to_owned()) is Some(target) &&
  target.parent == gateway.parent &&
  identified_entry(target, duplicates) &&
  target.node.uri == @model.bpmn &&
  is_a(doc, target, "FlowNode") &&
  !kind(target, "StartEvent") &&
  !kind(target, "BoundaryEvent") &&
  !is_true(doc, target, "triggeredByEvent")
}

///|
fn default_flow_choice(entry : @model.Entry) -> DefaultFlowChoice {
  { id: id(entry), name: attr(entry, "name"), }
}

///|
pub fn gateway_default_options(
  doc : Document,
  gateway_id : String,
) -> GatewayDefaultOptions? {
  let duplicates = duplicate_ids(doc)
  guard !duplicates.contains(gateway_id) &&
    doc.lookup(gateway_id) is Some(gateway) &&
    exclusive_gateway_scope(doc, gateway) is Some(scope) else {
    return None
  }
  let reference = gateway.node.get("default")
  let current = match reference {
    Some(raw) =>
      match doc.resolve(gateway, raw.trim().to_owned()) {
        Some(flow) if outgoing_default_flow(doc, gateway, flow, duplicates) =>
          Some(default_flow_choice(flow))
        _ => None
      }
    None => None
  }
  let alternatives = doc
    .children(scope)
    .filter_map(flow => {
      if current.map(choice => choice.id) != flow.id() &&
        outgoing_default_flow(doc, gateway, flow, duplicates) &&
        !@model_ops.has_child(flow, "conditionExpression") {
        Some(default_flow_choice(flow))
      } else {
        None
      }
    })
  Some({ reference, current, alternatives, })
}

///|
pub fn set_gateway_default(
  doc : Document,
  gateway_id : String,
  flow_id : String?,
) -> Unit raise Failure {
  let gateway = required(doc, gateway_id)
  guard exclusive_gateway_scope(doc, gateway) is Some(_) else {
    raise fail(
      "invalid-default-gateway",
      "Select a BPMN Exclusive Gateway in a flow scope",
      id=gateway_id,
    )
  }
  let reference = gateway.node.get("default")
  match flow_id {
    None => {
      guard reference is Some(_) else {
        raise fail(
          "unchanged-default-flow",
          "The gateway has no default flow",
          id=gateway_id,
        )
      }
      gateway.node.unset("default")
    }
    Some(flow_id) => {
      let flow = required(doc, flow_id)
      guard outgoing_default_flow(doc, gateway, flow, duplicate_ids(doc)) else {
        raise fail(
          "invalid-default-flow",
          "Select an outgoing Sequence Flow with resolved endpoints in the gateway's scope",
          id=flow_id,
        )
      }
      guard !@model_ops.has_child(flow, "conditionExpression") else {
        raise fail(
          "conditioned-default-flow",
          "A default flow cannot have a condition expression",
          id=flow_id,
        )
      }
      guard !(reference is Some(raw) &&
        doc.resolve(gateway, raw.trim().to_owned()) is Some(current) &&
        current.index == flow.index) else {
        raise fail(
          "unchanged-default-flow",
          "The flow is already the default",
          id=flow_id,
        )
      }
      gateway.node.set("default", flow_id)
    }
  }
}
